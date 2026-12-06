import { TradingWorld, PLAYER, AI, quantities } from '../game/world.js'
import { catalog, commodityIds } from '../game/catalog.js'
import { CHALLENGE_TICKS, DEFAULT_TICK_INTERVAL_MS } from '../game/rules.js'
import { integer, keys, normalizeAction, record } from '../protocol/validate.js'
import {
  ENGINE_VERSION, RULES_VERSION, type ActionV1, type ActorRole, type CheckpointV1, type CommandReceiptV1,
  type EventPageV1, type EventV1, type ReplayInputV1, type ReplaySegmentV1, type ReplayV1,
  type SessionOptions, type SnapshotV1, type WorldEvent,
} from '../protocol/v1.js'
import type { Speed } from './types.js'
import { depthBandWidth, priceBands } from './depthBands.js'

const EVENT_CAP = 2048
const SEGMENT_TICKS = 250
const SEGMENT_INPUTS = 1000
export const CHALLENGE_COMMAND_CAP = 10_000
let nextRunId = 0

function hash(value: unknown, start = 0x811c9dc5) {
  const text = JSON.stringify(value)
  let h = start
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193)
  return h >>> 0
}

function freeze<T>(value: T): T {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    for (const child of Object.values(value)) freeze(child)
    Object.freeze(value)
  }
  return value
}

type ReceiptCache = { latest: number; receipts: Map<number, { key: string; value: CommandReceiptV1 }> }
const receiptCache = (): ReceiptCache => ({ latest: 0, receipts: new Map() })
const controls = new Set(['TRIGGER_EVENT','SET_TAX','REFRESH_CONTACT'])
const companionActions = new Set(['BUY_NOW','SELL_NOW','LIST_ITEMS','CANCEL_LISTING','BARTER','SET_SUPPLY_STRATEGY','SET_REST'])

export class MarketSession {
  readonly runId: number
  readonly options: Readonly<Required<SessionOptions>>
  private readonly world: TradingWorld
  private tick = 0
  private revision = 0
  private running = false
  private speed: Speed = 1
  private eventSeq = 0
  private trace = 0x811c9dc5
  private causeId: number | null = null
  private readonly events = new Array<EventV1>(EVENT_CAP)
  private readonly caches = { player: receiptCache(), ai: receiptCache() }
  private cached?: SnapshotV1
  private readonly bandCache: { bookVersion: number; reference: number; rows: ReturnType<typeof priceBands> }[] = []
  private segmentIndex = 0
  private segmentStart: CheckpointV1
  private segments: ReplaySegmentV1[] = []
  private inputs: ReplayInputV1[] = []
  private commandCount = 0

  constructor(options: SessionOptions = {}) {
    const { mode = 'challenge', seed = 42, ai = false } = options
    if ((mode !== 'sandbox' && mode !== 'challenge') || !integer(seed, 0, 0xffff_ffff) || typeof ai !== 'boolean')
      throw RangeError('Invalid session options')
    this.options = Object.freeze({ mode, seed: seed || 0, ai })
    this.runId = ++nextRunId
    this.world = new TradingWorld(this.options.seed, ai, event => this.emit(event))
    this.segmentStart = this.checkpoint()
  }

  get seed() { return this.options.seed }
  get currentTick() { return this.tick }
  get recordedCommandCount() { return this.commandCount }
  private get ended() { return this.options.mode === 'challenge' && this.tick >= CHALLENGE_TICKS }

  private emit(event: WorldEvent) {
    const seq = ++this.eventSeq
    const entry = { schemaVersion: 1 as const, seq, tick: this.tick, causeId: this.causeId, ...event }
    this.trace = hash(entry, this.trace)
    this.events[(seq - 1) % EVENT_CAP] = freeze({ ...entry, runId: this.runId })
  }

  readEvents(runId: number, afterSeq: number): EventPageV1 {
    const meta = { runId: this.runId, lastEventSeq: this.eventSeq }
    if (runId !== this.runId || !integer(afterSeq, Math.max(0, this.eventSeq - EVENT_CAP), this.eventSeq))
      return { status: 'resync', ...meta }
    const events: EventV1[] = []
    for (let seq = afterSeq + 1; seq <= this.eventSeq; seq++) events.push(this.events[(seq - 1) % EVENT_CAP])
    return { status: 'ok', ...meta, events }
  }

  dispatch(command: unknown) { return this.dispatchFrom('player', command) }
  dispatchAI(command: unknown) { return this.dispatchFrom('ai', command) }

  private dispatchFrom(role: ActorRole, raw: unknown): CommandReceiptV1 {
    const commandId = record(raw) && integer(raw.commandId, 1) ? raw.commandId : null
    const reject = (reason: CommandReceiptV1['reason']) => freeze({ commandId, tick: this.tick, ok: false, reason })
    if (!record(raw) || commandId === null || raw.schemaVersion !== 1 || !integer(raw.runId, 1) ||
        !keys(raw, ['schemaVersion','runId','commandId','type','payload'])) return reject('invalidEnvelope')
    if (raw.runId !== this.runId) return reject('staleRun')
    const action = normalizeAction(raw.type, raw.payload)
    if (!action) return reject('invalidCommand')
    if (role === 'ai' && (!this.options.ai || !companionActions.has(action.type))) return reject('forbidden')
    if (action.type === 'REFRESH_CONTACT' && this.options.mode !== 'sandbox') return reject('forbidden')
    const cache = this.caches[role]
    const key = JSON.stringify(action)
    const seen = cache.receipts.get(commandId)
    if (seen) return seen.key === key ? seen.value : reject('commandConflict')
    if (commandId <= cache.latest) return reject('staleCommand')
    if (this.ended) return reject('challengeEnded')
    if (this.options.mode === 'challenge' && this.commandCount === CHALLENGE_COMMAND_CAP) return reject('commandLimit')

    const tick = this.tick
    this.inputs.push({ tick, commandId, actor: role, action })
    cache.latest = commandId
    this.commandCount++
    this.causeId = commandId
    this.trace = hash([role, commandId, action], this.trace)
    try {
      const result = this.execute(role, action)
      const receipt = freeze({ commandId, tick, ...result })
      cache.receipts.set(commandId, { key, value: receipt })
      if (this.options.mode === 'sandbox' && cache.receipts.size > SEGMENT_INPUTS)
        cache.receipts.delete(cache.receipts.keys().next().value!)
      this.emit({ type: 'COMMAND', payload: { actor: role, receipt } })
      this.revision++
      return receipt
    } finally {
      this.causeId = null
      this.sealIfNeeded()
    }
  }

  private execute(role: ActorRole, action: ActionV1): Omit<CommandReceiptV1, 'commandId' | 'tick'> {
    switch (action.type) {
      case 'PAUSE': this.running = false; break
      case 'RESUME': this.running = true; break
      case 'SET_SPEED': this.speed = action.payload.speed; break
      case 'STEP':
        if (this.running) return { ok: false, reason: 'mustPause' }
        this.advance(1)
        break
      default: {
        const result = this.world.execute(role, action, this.tick)
        if (result.ok && controls.has(action.type)) this.world.manualEventsTriggered = true
        return result
      }
    }
    return { ok: true, reason: 'applied' }
  }

  advance(steps: number) {
    if (!integer(steps, 0, 100_000) || this.tick > Number.MAX_SAFE_INTEGER - steps - 1_000)
      throw RangeError('Invalid step count')
    for (let step = 0; step < steps && !this.ended; step++) {
      this.world.step(++this.tick, this.options.mode === 'challenge')
      if (this.ended) this.running = false
      this.revision++
      if (this.causeId === null) this.sealIfNeeded()
    }
  }

  batch() { if (this.running) this.advance(1) }
  audit() { this.world.audit(this.tick) }
  standings() { return freeze(this.world.standings(this.tick)) }

  previewListing(assetId: unknown, qty: number, price: number) {
    const asset = commodityIds.findIndex(id => id === assetId)
    if (asset < 0 || !integer(qty, 1, 10) || !integer(price, 1, 1_000_000)) return null
    return freeze(this.world.previewListing(asset, qty, price))
  }

  snapshot(): SnapshotV1 {
    if (this.cached?.revision === this.revision) return this.cached
    const w = this.world
    const a = w.ledger.account('system_recovery')
    const markets = Object.fromEntries(commodityIds.map((id, i) => {
      const book = w.books[i], reference = w.official.prices[i], width = depthBandWidth(catalog[i].referencePrice)
      let cached = this.bandCache[i]
      if (cached?.bookVersion !== book.version || cached.reference !== reference) {
        cached = { bookVersion: book.version, reference, rows: priceBands(book, width, reference, PLAYER) }
        this.bandCache[i] = cached
      }
      const quote = w.previewListing(i, 1, 1)
      return [id, { ...w.marketStats[i], bids: book.depth('buy'), asks: book.depth('sell'),
        officialPrice: reference, referenceRevision: w.official.revisions[i],
        minListingPrice: quote.minListingPrice, maxListingPrice: quote.maxListingPrice,
        depthBandWidth: width, depthBands: cached.rows }]
    })) as Record<string, SnapshotV1['markets'][keyof SnapshotV1['markets']]>
    this.cached = freeze<SnapshotV1>({
      schemaVersion: 1, rulesVersion: RULES_VERSION, runId: this.runId, revision: this.revision, tick: this.tick,
      lastEventSeq: this.eventSeq, mode: this.options.mode, seed: this.seed, running: this.running, speed: this.speed,
      defaultTickIntervalMs: DEFAULT_TICK_INTERVAL_MS, endTick: this.options.mode === 'challenge' ? CHALLENGE_TICKS : null,
      ended: this.ended, manualEventsTriggered: w.manualEventsTriggered, catalog,
      player: { ...w.actor(PLAYER, this.tick), warehouse: w.warehouse.snapshot() },
      ai: this.options.ai ? w.actor(AI, this.tick) : null,
      contacts: w.contactSnapshots(this.tick), leaderboard: w.leaderboard(this.tick), markets: markets as SnapshotV1['markets'],
      economy: { money: w.ledger.money, taxes: w.ledger.taxes, taxPool: w.ledger.taxPool, publicCash: a.cash + a.locked + w.ledger.account('system_sealed').cash + w.ledger.taxPool,
        baseTaxBps: w.baseTaxBps, taxBps: w.taxBps, produced: quantities(w.ledger.produced), consumed: quantities(w.ledger.consumed),
        ...w.publicState() },
      activeEvents: [...w.activeEvents.values()], stats: { ...w.stats, barters: { ...w.stats.barters } },
      eventReadyAt: w.eventReadyAt(),
    })
    return this.cached
  }

  checkpoint(): CheckpointV1 {
    const h = hash([this.options, this.tick, this.running, this.speed, this.caches.player.latest,
      this.caches.ai.latest, this.world.replayState()], this.trace)
    return { tick: this.tick, digest: h.toString(16).padStart(8, '0') }
  }

  private sealIfNeeded() {
    if (this.tick - this.segmentStart.tick < SEGMENT_TICKS && this.inputs.length < SEGMENT_INPUTS) return
    const end = this.checkpoint()
    this.segments.push(freeze({ index: this.segmentIndex++, start: this.segmentStart, inputs: this.inputs, end }))
    this.inputs = []
    this.segmentStart = end
  }

  // Hosts persist drained segments before dropping them. Challenge history stays exportable.
  takeReplaySegments(): readonly ReplaySegmentV1[] {
    if (this.options.mode !== 'sandbox') return []
    const segments = this.segments
    this.segments = []
    return segments
  }

  exportReplay(): ReplayV1 {
    const final = this.checkpoint()
    const tail = { index: this.segmentIndex, start: this.segmentStart, inputs: [...this.inputs], end: final }
    return freeze({
      schemaVersion: 1, engineVersion: ENGINE_VERSION, rulesVersion: RULES_VERSION, options: this.options,
      manualEventsTriggered: this.world.manualEventsTriggered, segments: [...this.segments, tail], final,
      result: this.ended ? this.world.leaderboard(this.tick).player : null,
    })
  }
}
