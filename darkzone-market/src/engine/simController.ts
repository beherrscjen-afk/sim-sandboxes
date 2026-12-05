import { Economy } from './agents'
import { LlmPolicyAgent } from './llmPolicyAgent'
import {
  assets,
  type PolicyConfig,
  type EventMessage,
  reference,
  type Asset,
  type Candle,
  type Command,
  type EventLine,
  type OrderReason,
  type Receipt,
  type Snapshot,
  type Speed,
  type Ticket,
  type Trade,
} from './types'

// Reconcile small value objects. Immutable history entries are reused even as
// the window slides, without recursively visiting each OHLC field.
function share<T>(old: T | undefined, value: T): T {
  if (value === old || !value || typeof value !== 'object' || Object.isFrozen(value)) return value
  const before = old as Record<string, unknown> | undefined
  const next = value as Record<string, unknown>
  const keys = Object.keys(next)
  let same = !!before && Object.keys(before).length === keys.length
  for (const key of keys) {
    next[key] = share(before?.[key], next[key])
    if (next[key] !== before?.[key]) same = false
  }
  return same ? old! : Object.freeze(value)
}
const flat = (tick: number, price: number): Candle =>
  Object.freeze({ tick, open: price, high: price, low: price, close: price, volume: 0 })

export class SimController {
  private world!: Economy
  private snapshot!: Snapshot
  private listeners = new Set<() => void>()
  private timer?: ReturnType<typeof setInterval>
  private runId = 0
  private version = 0
  private tick = 0
  private speed: Speed = 1
  private running = true
  private seed = 42
  private queue: Command[] = []
  private rejectedCommand: OrderReason | null = null
  private receipt: Receipt | null = null
  private events: EventLine[] = []
  private bars: Candle[][] = []
  private distributionAt = 0
  private log = (message: EventMessage) => {
    this.events = [...this.events.slice(-99), Object.freeze({ tick: this.tick, message: Object.freeze(message) })]
  }
  private policy = new LlmPolicyAgent(this.log)
  private trade = (a: Asset, t: Trade) => {
    const bars = this.bars[a],
      i = bars.length - 1,
      b = bars[i]
    bars[i] = Object.freeze({
      ...b,
      high: Math.max(b.high, t.price),
      low: Math.min(b.low, t.price),
      close: t.price,
      volume: b.volume + t.qty,
    })
  }

  constructor(
    seed = 42,
    private warmup = 0,
  ) {
    if (!Number.isInteger(warmup) || warmup < 0 || warmup > 500) throw new RangeError('warmup')
    this.reset(seed)
  }
  getSnapshot = () => this.snapshot
  maxOrderQty(ticket: Omit<Ticket, 'qty'>) {
    if (!ticket || !assets.includes(ticket.asset)) return 0
    return this.world.books[ticket.asset].maxOrderQty('player', ticket, this.world.taxBps)
  }
  subscribe = (listener: () => void) => {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }
  get diagnostics() {
    return { timers: Number(this.timer !== undefined), subscriptions: this.listeners.size }
  }
  audit() {
    this.world.audit()
  }

  reset(seed = this.seed) {
    if (!Number.isInteger(seed) || seed < 0 || seed > 0xffffffff) throw new RangeError('seed')
    this.seed = seed
    this.runId++
    this.tick = 0
    this.receipt = null
    this.queue = []
    this.rejectedCommand = null
    this.events = []
    this.bars = reference.map((p) => [flat(0, p)])
    this.world = new Economy(seed, this.log, this.trade)
    this.log({ kind:'start',seed })
    if (this.policy.status.enabled) this.policy.configure({enabled:true})
    for (let n = 0; n < this.warmup; n++) this.step(true, true)
    this.publish(true)
  }
  start() {
    // No elapsed-time backlog. A throttled callback runs at most one batch.
    this.timer ??= setInterval(() => this.batch(), 100)
  }
  stop() {
    clearInterval(this.timer)
    this.timer = undefined
    if (this.policy.status.enabled || this.policy.status.hasKey) this.configurePolicy({enabled:false,key:''})
  }
  setRunning(running: boolean) {
    this.running = running
    this.publish()
  }
  setSpeed(speed: Speed) {
    if (![1, 2, 5].includes(speed)) throw new RangeError('speed')
    this.speed = speed
    this.publish()
  }
  configurePolicy(config: PolicyConfig) {
    this.policy.configure(config)
    this.publish()
  }
  dispatch(command: Command) {
    if (this.queue.length >= 100) {
      this.rejectedCommand = 'queueFull'
      return false
    }
    if (command && typeof command === 'object') {
      if (command.type === 'order' && command.ticket && typeof command.ticket === 'object') {
        const { asset, side, kind, qty, price } = command.ticket
        this.queue.push({ type: 'order', ticket: { asset, side, kind, qty, price } })
        return true
      }
      if (command.type === 'cancel') {
        const { asset, id } = command
        this.queue.push({ type: 'cancel', asset, id })
        return true
      }
      if (command.type === 'shock' && ['mint', 'tax', 'panic', 'drop'].includes(command.shock) &&
          (command.delta === undefined || command.delta === 1 || command.delta === -1)) {
        const { shock, delta } = command
        this.queue.push({ type: 'shock', shock, delta })
        return true
      }
    }
    this.rejectedCommand = 'invalidCommand'
    return false
  }

  private step(advance: boolean, warmingUp = false) {
    if (advance) {
      this.tick++
      this.world.begin(this.tick)
      for (const a of assets) {
        const bars = this.bars[a]
        bars.push(flat(this.tick, this.world.books[a].price))
        if (bars.length > 500) bars.shift()
      }
    }
    this.policy.process(this.runId)
    const pending: { c: Exclude<Command, { type: 'shock' }>; bps: number }[] = []
    for (const c of this.queue) {
      if (c.type === 'shock') {
        if (['mint', 'tax', 'panic', 'drop'].includes(c.shock)) this.world.shock(c.shock, this.tick, c.delta)
        continue
      }
      pending.push({ c, bps: this.world.taxBps })
    }
    this.queue.length = 0
    const manual = () => {
      for (const { c, bps } of pending) this.execute(c, bps)
      if (this.rejectedCommand) {
        this.recordReceipt({ ok: false, filled: 0, remaining: 0, reason: this.rejectedCommand })
        this.rejectedCommand = null
      }
    }
    if (advance)
      this.world.step(
        this.tick,
        !warmingUp && this.policy.status.enabled ? this.policy.bias(this.world.macro(this.tick).inflation) : 0,
        manual,
      )
    else manual()
  }

  private execute(c: Exclude<Command, { type: 'shock' }>, bps: number) {
    const a = c.type === 'order' ? c.ticket.asset : c.asset
    const book = assets.includes(a) && this.world.books[a]
    const r = !book
      ? {
          ok: false,
          filled: 0,
          remaining:
            c.type === 'order' && Number.isSafeInteger(c.ticket.qty) && c.ticket.qty > 0
              ? c.ticket.qty
              : 0,
          reason: 'invalidAsset' as const,
        }
      : c.type === 'order'
        ? book.place('player', c.ticket, bps, this.tick)
        : book.cancel('player', c.id)
    this.recordReceipt(book ? { ...r, asset: a } : r)
  }

  private recordReceipt(receipt: Receipt) {
    this.receipt = Object.freeze(receipt)
    this.log({kind:'order',receipt:this.receipt})
  }

  // CLI and browser use exactly the same fixed-step batch.
  batch() {
    if (this.running) this.policy.request(this.snapshot)
    for (let n = 0; n < (this.running ? this.speed : 1); n++) this.step(this.running)
    if (this.running || this.events !== this.snapshot.events || performance.now() >= this.distributionAt)
      this.publish()
  }
  private publish(reset = false) {
    const old = reset ? undefined : this.snapshot
    const now = performance.now()
    let distribution = old?.distribution
    if (!distribution || now >= this.distributionAt) {
      distribution = this.world.distribution()
      this.distributionAt = now + 1000
    }
    const markets = assets.map((a) => {
      const b = this.world.books[a]
      return {
        price: b.price,
        candles: this.bars[a].slice(),
        trades: b.trades.slice(),
        bids: b.depth('buy'),
        asks: b.depth('sell'),
      }
    })
    this.snapshot = share<Snapshot>(old, {
      runId: this.runId,
      version: ++this.version,
      seed: this.seed,
      tick: this.tick,
      running: this.running,
      speed: this.speed,
      policy: this.policy.status,
      markets,
      distribution,
      events: this.events,
      receipt: this.receipt,
      macro: this.world.macro(this.tick),
      comparison: this.world.comparison(),
      player: this.world.player(),
    })
    for (const listener of this.listeners) listener()
  }
}
