import { Ledger, fee } from '../engine/ledger.js'
import { OrderBook } from '../engine/orderBook.js'
import type { OrderReason, Receipt, Side, Trade } from '../engine/types.js'
import { catalog, commodityIds, assetIndex, type CommodityId } from './catalog.js'
import { Warehouse } from './warehouse.js'
import {
  barterIds, barterSlots, barterRecipe, CHALLENGE_TICKS, drawSupply, eventDuration, eventIds, INITIAL_CASH,
  INITIAL_PUBLIC_CASH, INITIAL_STOCK, liquidationFloor, recoveryPrice, recoveryQuantity, SUPPLY_INTERVAL,
  type BarterId, type EventId, type SupplyStrategy,
} from './rules.js'
import { createNpcStates, decideNpc, npcInitialCash, npcInitialStock, NpcScheduler, rememberNpcBuy, type NpcState } from './npc.js'
import { drawPreparation, OperationCalendar, shouldNpcParticipate, SupplyMarkers } from './operations.js'
import { listingQuote, OfficialPrices, referenceInterval } from './pricing.js'
import type { ActionV1, ActiveEvent, ActorRole, CommandReceiptV1, Quantities, WorldEvent } from '../protocol/v1.js'

export const PLAYER = 'player'
export const AI = 'ai'
const SYSTEM = 'system_recovery'
const SEALED = 'system_sealed'
export const zeros = () => commodityIds.map(() => 0)
export const quantities = (items: readonly number[]) =>
  Object.fromEntries(commodityIds.map((id, i) => [id, items[i]])) as Quantities
const sum = (items: readonly number[]) => items.reduce((n, q) => n + q, 0)
const ok = { ok: true, reason: 'applied' } as const
type Result = Omit<CommandReceiptV1, 'commandId' | 'tick'>
const fail = (reason: Result['reason']): Result => ({ ok: false, reason })
const orderResult = (order: Receipt): Result => ({ ok: order.ok, reason: order.reason, order })
const listingsCap = 8
const participantStart = [...INITIAL_STOCK]

type Participant = { id: string; capacity: number; strategy: SupplyStrategy; pending: SupplyStrategy | null;
  resting: boolean; nextResting: boolean; lockedRest: boolean; capacityRest: boolean; lastRebate: number }
type Contact = { id: BarterId; revision: number; cycle: number; nextTick: number; interval: number; limit: number; used: Map<string, number> }

export class TradingWorld {
  readonly ledger = new Ledger(0, zeros(), commodityIds.length)
  readonly books: OrderBook[]
  readonly participants = new Map<string, Participant>()
  readonly activeEvents = new Map<EventId, ActiveEvent>()
  readonly warehouse = new Warehouse()
  readonly stats = { barters: Object.fromEntries(barterIds.map(id => [id, 0])) as Record<BarterId, number>, skippedDrops: 0, expansions: 0,
    prepValue: 0, emergencyValue: 0, prepCompleted: 0, prepFailed: 0, restRounds: 0, recycled: 0, levied: 0, attritionUnits: 0 }
  readonly official = new OfficialPrices()
  readonly markers = new SupplyMarkers()
  private readonly calendar: OperationCalendar
  private readonly initialParticipantCash: number
  private readonly lastEvent = new Map<EventId, number>()
  private lastGlobalEvent = -96
  private readonly sequestration: { until: number; amount: number }[] = []
  private readonly dumpOrders = new Set<number>()
  private preparationBuyer: string | null = null
  private preparationMarketSpend = 0
  private cashWarning = 0
  private recycling = false
  listingFees = 0
  readonly marketStats = catalog.map(item => ({
    price: item.referencePrice, low: null as number | null, high: null as number | null,
    lastSystemPrice: null as number | null, naturalVolume: 0, systemVolume: 0,
  }))
  private readonly lastNatural = catalog.map(() => null as number | null)
  private readonly contacts: Contact[]
  private readonly npcs: NpcState[]
  private readonly npcById: Map<string,NpcState>
  private readonly scheduler: NpcScheduler
  private readonly listed = new Map<number, number[]>()
  private listingInFlight: number[] | null = null
  private readonly oddOrders = new Set<number>()
  baseTaxBps = 100
  manualEventsTriggered = false

  constructor(readonly seed: number, ai: boolean, private readonly emit: (event: WorldEvent) => void) {
    this.npcs = createNpcStates(seed)
    this.npcById = new Map(this.npcs.map(npc => [npc.id, npc]))
    this.scheduler = new NpcScheduler(this.npcs)
    this.contacts = barterSlots.map(s => ({ ...s, revision: 0, cycle: 0, nextTick: s.firstRefreshTick, used: new Map() }))
    this.ledger.add(SYSTEM, INITIAL_PUBLIC_CASH, zeros())
    this.ledger.add(SEALED, 0, zeros())
    this.addParticipant(PLAYER, 'balanced_runner')
    if (!this.warehouse.addBatch(participantStart)) throw Error('Invalid warehouse endowment')
    if (ai) this.addParticipant(AI, 'balanced_runner')
    for (const npc of this.npcs) this.addParticipant(npc.id, npc.strategy, npcInitialCash(npc), npcInitialStock(npc))
    this.calendar = new OperationCalendar(this.npcs.map(npc => npc.id), ai)
    this.initialParticipantCash = this.participantCash()
    this.books = catalog.map((item, index) => {
      const book = new OrderBook(index, this.ledger, item.referencePrice, (a, t) => this.onTrade(a, t))
      book.accepts = (maker, taker, qty) => {
        const buy = maker.side === 'buy' ? maker : taker
        return buy.id || buy.owner === this.preparationBuyer ? qty : Math.min(qty, this.buyCapacity(buy.owner, index, qty))
      }
      return book
    })
    this.seedOpeningOrders()
    this.recovery(0)
  }

  private addParticipant(id: string, strategy: SupplyStrategy, cash = INITIAL_CASH, stock: readonly number[] = participantStart) {
    this.participants.set(id, { id, strategy, pending: null, capacity: 50,
      resting: false, nextResting: false, lockedRest: false, capacityRest: false, lastRebate: -48 })
    this.ledger.add(id, cash, stock)
  }

  private seedOpeningOrders() {
    for (let a = 0; a < catalog.length; a++) {
      const ref = catalog[a].referencePrice
      // Initial orders are ordinary cash and stock reservations from distinct participants.
      for (let level = 0; level < 3; level++) {
        const seller = this.npcs[a * 6 + level]
        if (participantStart[a]) this.place(seller.id, 'sell', a, 1, 0, ref + level, true)
        const buyer = this.npcs[a * 6 + 3 + level]
        this.place(buyer.id, 'buy', a, 1, 0, Math.floor(ref * (98 - level) / 100), true)
      }
    }
  }

  get taxBps() {
    return this.activeEvents.has('TEMP_TAX') ? Math.max(600, this.baseTaxBps) : this.baseTaxBps
  }

  previewListing(asset: number, qty: number, price: number) {
    return { ...listingQuote(this.official.prices[asset], catalog[asset].referencePrice, qty, price, this.taxBps,
      this.activeEvents.has('TEMP_TAX')), referenceRevision: this.official.revisions[asset] }
  }

  participantCash() {
    let cash = 0
    for (const id of this.participants.keys()) cash += this.ledger.account(id).cash
    return cash
  }

  publicState() {
    const treasury = this.ledger.account(SYSTEM), sealed = this.ledger.account(SEALED)
    return { publicAvailable: treasury.cash, publicFrozen: treasury.locked, publicSealed: sealed.cash,
      publicStock: quantities(treasury.stock), listingFees: this.listingFees, participantCash: this.participantCash() }
  }

  eventReadyAt() {
    return Object.fromEntries(eventIds.map(event => [event, Math.max(0, this.lastGlobalEvent + 48,
      (this.lastEvent.get(event) ?? -96) + 96)])) as Record<EventId, number>
  }

  private used(id: string) {
    const account = this.ledger.account(id)
    return sum(account.stock) + sum(account.held)
  }

  private npcSpace(id: string) {
    const reservedIncoming = this.ledger.orders(id).reduce((n, o) => n + (o.side === 'buy' ? o.qty : 0), 0)
    return this.participants.get(id)!.capacity - this.used(id) - reservedIncoming
  }

  private buyCapacity(id: string, asset: number, limit: number) {
    if (id === SYSTEM) return limit
    if (id !== PLAYER) return Math.max(0, this.npcSpace(id))
    return this.warehouse.fitCount(asset, limit)
  }

  private expand(id: string) {
    const account = this.ledger.account(id)
    const cash = account.cash + account.locked
    let capacity: number
    if (id === PLAYER) {
      if (!this.warehouse.expand(cash)) return
      capacity = this.warehouse.snapshot().capacity
    } else {
      const p = this.participants.get(id)!
      if (p.capacity === 100 || cash < 65_000) return
      capacity = p.capacity = 100
    }
    this.stats.expansions++
    this.emit({ type: 'WAREHOUSE_EXPANDED', payload: { id, capacity } })
  }

  private onTrade(asset: number, trade: Trade) {
    const { buyer, seller, qty, makerOrderId, takerOrderId, side, price, buyTax } = trade
    const preparation = buyer === this.preparationBuyer
    if (preparation && seller !== SYSTEM) {
      // The treasury recycles cash into real equipment deliveries. The lot
      // leaves the economy here, so it cannot be cycled for repeat rebates.
      const deliveredValue = Math.min(price, this.official.prices[asset]) * qty
      const credit = Math.min(Math.floor(deliveredValue * 60 / 100), this.ledger.account(SYSTEM).cash)
      if (!this.ledger.transferCash(SYSTEM, seller, credit)) throw Error('Preparation seller rebate failed')
      this.stats.recycled += credit
      this.preparationMarketSpend += qty * price + buyTax
    }
    const npc = this.npcById.get(buyer)
    if (npc && !preparation) rememberNpcBuy(npc, asset, this.ledger.account(buyer).stock[asset] - qty, qty, price + buyTax / qty)
    if (preparation) {
      const units = zeros()
      units[asset] = qty
      if (!this.ledger.consume(buyer, units)) throw Error('Preparation purchase could not be consumed')
    } else if (buyer === PLAYER) {
      if (!this.warehouse.add(asset, qty, trade.tick + 24)) throw Error('Matched buy exceeded placement capacity')
    } else if (buyer !== SYSTEM) this.markers.record(buyer, asset, qty, trade.tick)
    if (seller === PLAYER) {
      const orderId = side === 'buy' ? makerOrderId : takerOrderId
      if (orderId !== null) {
        const ids = side === 'buy' ? this.listed.get(orderId) : this.listingInFlight
        if (!ids || !this.warehouse.sold(ids.splice(0, qty))) throw Error('Lost listed instance')
        if (ids.length === 0) this.listed.delete(orderId)
      } else if (!this.warehouse.take(asset, qty, trade.tick)) throw Error('Matched sell exceeded free grid stock')
    }
    const system = buyer === SYSTEM || seller === SYSTEM
    if (buyer === SYSTEM) {
      const treasury = this.ledger.account(SYSTEM)
      const units = zeros()
      const cap = [80,40,12][catalog[asset].tier - 1]
      units[asset] = Math.min(qty, Math.max(0, treasury.stock[asset] + treasury.held[asset] - cap))
      if (!this.ledger.consume(SYSTEM, units)) throw Error('System recovery could not consume acquired stock')
    } else if (seller === SYSTEM && !this.ledger.orders(SYSTEM).some(o => o.id === makerOrderId)) {
      this.dumpOrders.delete(makerOrderId)
    }
    const offAnchor = this.oddOrders.has(makerOrderId)
    if (offAnchor && !this.ledger.orders(seller).some(o => o.id === makerOrderId)) this.oddOrders.delete(makerOrderId)
    const stats = this.marketStats[asset]
    if (system) {
      stats.systemVolume += qty
      stats.lastSystemPrice = price
    } else if (!preparation) {
      stats.price = price
      stats.low = Math.min(stats.low ?? price, price)
      stats.high = Math.max(stats.high ?? price, price)
      stats.naturalVolume += qty
      if (!offAnchor) this.lastNatural[asset] = price
      this.official.trade(asset, { tick: trade.tick, price, qty, buyer, seller })
    }
    const { tick: _tick, ...payload } = trade
    this.emit({ type: 'TRADE', payload: { ...payload, assetId: commodityIds[asset], system, officialPrice: this.official.prices[asset],
      source: seller === SYSTEM ? 'stateDump' : buyer === SYSTEM ? 'recovery' : preparation ? 'preparation' : 'market' } })
    if (buyer !== SYSTEM) this.expand(buyer)
    if (seller !== SYSTEM) this.expand(seller)
  }

  private place(id: string, side: Side, asset: number, qty: number, tick: number, price?: number, limit = false) {
    return this.books[asset].place(id, { asset, side, qty, kind: limit ? 'limit' : 'market', price },
      this.taxBps, tick, limit ? undefined : price)
  }

  private cancel(id: string, asset: number, orderId: number): Result {
    if (!this.ledger.orders(id).some(o => o.id === orderId && o.asset === asset)) return fail('noOrder')
    const items = this.listed.get(orderId)
    if (items && !this.warehouse.unlist(items)) return fail('NO_PLACEMENT')
    this.listed.delete(orderId)
    this.oddOrders.delete(orderId)
    this.dumpOrders.delete(orderId)
    return orderResult(this.books[asset].cancel(id, orderId))
  }

  private sellable(id: string, asset: number, tick: number) {
    return id === PLAYER ? this.warehouse.itemsFor(asset, 200, tick).length :
      this.ledger.account(id).stock[asset] - this.markers.blocked(id, asset)
  }

  private gridStock(id: string, asset: number) {
    return id === PLAYER ? this.warehouse.itemsFor(asset, 200).length : this.ledger.account(id).stock[asset]
  }

  private list(id: string, asset: number, qty: number, price: number, tick: number,
    instanceIds?: number[], maxFee?: number, referenceRevision?: number, minNet?: number): Result {
    if (this.ledger.orders(id).filter(o => o.side === 'sell').length >= listingsCap) return fail('orderCap')
    const quote = this.previewListing(asset, qty, price)
    if ((referenceRevision !== undefined && referenceRevision !== quote.referenceRevision) ||
        (maxFee !== undefined && quote.fee > maxFee) || (minNet !== undefined && quote.net < minNet)) return fail('staleQuote')
    if (!quote.withinLimits) return fail('listingLimit')
    if (this.ledger.account(id).cash < quote.fee) return fail('cashShort')
    if (this.sellable(id, asset, tick) < qty) return fail(
      this.gridStock(id, asset) >= qty ? 'operationMarked' : 'stockShort')
    if (id !== PLAYER) {
      if (!this.ledger.transferCash(id, SYSTEM, quote.fee)) throw Error('Listing fee preflight failed')
      const order = this.place(id, 'sell', asset, qty, tick, price, true)
      this.finishListingFee(id, quote.fee, order.ok)
      return { ...orderResult(order), ...(order.ok ? { listingFee: quote.fee } : {}) }
    }
    const ids = instanceIds ? [...instanceIds] : this.warehouse.itemsFor(asset, qty, tick)
    const originals = ids.map(item => this.warehouse.find(item)).filter(item => item !== undefined)
    if (originals.some(item => item.sellableAtTick > tick)) return fail('operationMarked')
    if (ids.length !== qty || originals.length !== qty || originals.some(item => item.assetId !== commodityIds[asset]) ||
        !this.warehouse.list(ids, tick)) return fail('stockShort')
    if (!this.ledger.transferCash(id, SYSTEM, quote.fee)) throw Error('Listing fee preflight failed')
    this.listingInFlight = ids
    const result = this.place(id, 'sell', asset, qty, tick, price, true)
    this.listingInFlight = null
    if (result.id) this.listed.set(result.id, ids)
    else if (ids.length && !this.warehouse.restoreListing(originals.filter(item => ids.includes(item.instanceId))))
      throw Error('Could not return unfilled listing')
    this.finishListingFee(id, quote.fee, result.ok)
    return { ...orderResult(result), ...(result.ok ? { listingFee: quote.fee } : {}) }
  }

  private finishListingFee(id: string, amount: number, accepted: boolean) {
    if (accepted) this.listingFees += amount
    else if (!this.ledger.transferCash(SYSTEM, id, amount)) throw Error('Listing fee refund failed')
  }

  private sell(id: string, asset: number, qty: number, tick: number, floor?: number): Result {
    const available = this.sellable(id, asset, tick)
    const missing = this.gridStock(id, asset) >= qty ? 'operationMarked' : 'stockShort'
    if (available < qty) {
      if (!available) return { ...fail(missing), order: { ok: false, filled: 0, remaining: qty, reason: 'stockShort' } }
      const attempt = this.place(id, 'sell', asset, available, tick, floor)
      const receipt = orderResult({ ...attempt, remaining: qty - attempt.filled, reason: attempt.remaining ? attempt.reason : 'stockShort', cancelledRemainder: true })
      return attempt.remaining ? receipt : { ...receipt, reason: missing }
    }
    return orderResult(this.place(id, 'sell', asset, qty, tick, floor))
  }

  private barter(id: string, offerId: BarterId, tick: number, revision?: number): Result {
    const slot = this.contacts.find(c => c.id === offerId)!
    if (revision !== undefined && revision !== slot.revision) return fail('staleOffer')
    const used = slot.used.get(id) ?? 0
    if (used >= slot.limit) return fail('barterLimit')
    const recipe = barterRecipe(this.seed, slot.id, slot.cycle)
    const { inputs, output, cashFee } = recipe
    const account = this.ledger.account(id)
    if (cashFee > account.cash) return fail('cashShort')
    if (!this.ledger.canConsume(id, inputs)) return fail('missingInputs')
    const result = zeros()
    result[output] = 1
    if (id === PLAYER) {
      const draft = this.warehouse.clone()
      for (let asset = 0; asset < inputs.length; asset++)
        if (inputs[asset] && !draft.consumeForOperations(asset, inputs[asset], tick, false)) return fail('missingInputs')
      if (!draft.add(output, 1)) return fail('NO_PLACEMENT')
      if (!this.ledger.convert(id, inputs, result)) return fail('inventoryCapacity')
      for (let asset = 0; asset < inputs.length; asset++) if (inputs[asset]) this.warehouse.consumeForOperations(asset, inputs[asset], tick, false)
      this.warehouse.add(output, 1)
    } else {
      if (this.npcSpace(id) + sum(inputs) < 1 || !this.ledger.convert(id, inputs, result)) return fail('inventoryCapacity')
      for (let asset = 0; asset < inputs.length; asset++) if (inputs[asset]) this.markers.consume(id, asset, inputs[asset])
    }
    if (!this.ledger.payPublic(id, cashFee)) throw Error('Barter fee preflight failed')
    slot.used.set(id, used + 1)
    this.stats.barters[slot.id]++
    this.emit({ type: 'BARTER_COMPLETED', payload: { actor: id, offerId } })
    return ok
  }

  private refresh(slot: Contact, tick: number) {
    slot.cycle++
    slot.revision++
    slot.used.clear()
    slot.nextTick = tick + slot.interval
    this.emit({ type: 'CONTACT_REFRESH', payload: { id: slot.id, revision: slot.revision } })
  }

  private trigger(event: EventId, assetId: CommodityId | undefined, tick: number): Result {
    if (this.activeEvents.has(event)) return fail('eventActive')
    if (tick < Math.max(this.lastGlobalEvent + 48, (this.lastEvent.get(event) ?? -96) + 96)) return fail('eventCooldown')
    const targeted = event === 'SHORTAGE' || event === 'STATE_DUMP'
    if (targeted && !assetId) return fail('eventTargetRequired')
    if (event === 'STATE_DUMP' && !this.stateDump(assetIndex(assetId!), tick)) return fail('eventUnavailable')
    if (event === 'CAPITAL_LEVY' && !this.levy(tick)) return fail('eventUnavailable')
    const active = { event, assetId: targeted ? assetId! : null, endsAt: tick + eventDuration[event] }
    this.activeEvents.set(event, active)
    this.lastGlobalEvent = tick
    this.lastEvent.set(event, tick)
    this.manualEventsTriggered = true
    this.emit({ type: 'EVENT_STARTED', payload: active })
    return ok
  }

  private sealCash(id: string, amount: number, tick: number) {
    if (!amount) return
    if (!this.ledger.transferCash(id, SEALED, amount)) throw Error('Invalid levy')
    const last = this.sequestration.at(-1)
    if (last?.until === tick + 48) last.amount += amount
    else this.sequestration.push({ until: tick + 48, amount })
    this.stats.levied += amount
  }

  private levy(tick: number) {
    const available = this.participantCash()
    const shares = [...this.participants.keys()].map(id => {
      const cash = this.ledger.account(id).cash
      const amount = Math.floor(Math.max(0, Math.min(cash, 50_000) - 10_000) * 8 / 100) +
        Math.floor(Math.max(0, cash - 50_000) * 12 / 100)
      return { id, amount: Math.min(amount, 8000, Math.floor(cash / 10)) }
    })
    let requested = shares.reduce((sum, item) => sum + item.amount, 0)
    let budget = Math.min(requested, Math.floor(available * 6 / 100), Math.max(0, available - Math.ceil(this.initialParticipantCash * 45 / 100)))
    if (!budget) return false
    for (const { id, amount } of shares) {
      if (!requested) break
      const share = Number(BigInt(budget) * BigInt(amount) / BigInt(requested))
      requested -= amount
      budget -= share
      this.sealCash(id, share, tick)
    }
    return true
  }

  private stateDump(asset: number, tick: number) {
    const qty = Math.min(Math.floor(this.ledger.account(SYSTEM).stock[asset] / 2), [20, 10, 4][catalog[asset].tier - 1])
    const ask = this.books[asset].best('sell'), last = this.lastNatural[asset]
    const anchor = ask === null ? last : last === null ? ask : Math.min(ask, last)
    if (!qty || anchor === null || anchor < this.official.prices[asset]) return false
    const quote = this.previewListing(asset, qty, anchor)
    const price = Math.max(quote.minListingPrice, recoveryPrice(asset) + 1, Math.min(quote.maxListingPrice, Math.floor(anchor * 88 / 100)))
    if (price >= anchor || price > quote.maxListingPrice) return false
    const order = this.place(SYSTEM, 'sell', asset, qty, tick, price, true)
    if (order.id) this.dumpOrders.add(order.id)
    return order.ok
  }

  execute(role: ActorRole, action: ActionV1, tick: number): Result {
    const id = role === 'player' ? PLAYER : AI
    if (role === 'ai' && (!this.participants.has(id) || !['BUY_NOW','SELL_NOW','LIST_ITEMS','CANCEL_LISTING','BARTER','SET_SUPPLY_STRATEGY','SET_REST'].includes(action.type)))
      return fail('forbidden')
    switch (action.type) {
      case 'BUY_NOW': return orderResult(this.place(id, 'buy', assetIndex(action.payload.assetId), action.payload.qty, tick, action.payload.priceLimit))
      case 'SELL_NOW': return this.sell(id, assetIndex(action.payload.assetId), action.payload.qty, tick, action.payload.priceLimit)
      case 'LIST_ITEMS': {
        const { assetId, qty, price, instanceIds, maxFee, referenceRevision, minNet } = action.payload
        return this.list(id, assetIndex(assetId), qty, price, tick, instanceIds, maxFee, referenceRevision, minNet)
      }
      case 'CANCEL_LISTING': return this.cancel(id, assetIndex(action.payload.assetId), action.payload.orderId)
      case 'BARTER': return this.barter(id, action.payload.offerId, tick, action.payload.offerRevision)
      case 'SET_REST':
        this.participants.get(id)!.nextResting = action.payload.resting
        return ok
      case 'MOVE_ITEM': {
        const { instanceId, zone, x, y, rotated, expectedRevision } = action.payload
        const result = this.warehouse.move(instanceId, zone, x, y, rotated, expectedRevision)
        return result.ok ? ok : fail(result.reason)
      }
      case 'ROTATE_ITEM': {
        const result = this.warehouse.rotate(action.payload.instanceId, action.payload.expectedRevision)
        return result.ok ? ok : fail(result.reason)
      }
      case 'AUTO_ORGANIZE_WAREHOUSE': {
        const result = this.warehouse.organize()
        return result.ok ? ok : fail(result.reason)
      }
      case 'SET_SUPPLY_STRATEGY':
        this.participants.get(id)!.pending = action.payload.strategy
        return ok
      case 'TRIGGER_EVENT': return this.trigger(action.payload.event, action.payload.assetId, tick)
      case 'SET_TAX':
        this.baseTaxBps = action.payload.bps
        return ok
      case 'REFRESH_CONTACT':
        this.manualEventsTriggered = true
        this.refresh(this.contacts.find(c => c.id === action.payload.offerId)!, tick)
        return ok
      default: return fail('invalidCommand')
    }
  }

  private availableStock(id: string, asset: number) {
    return id === PLAYER ? this.warehouse.availableForOperations(asset) : this.ledger.account(id).stock[asset]
  }

  private consumeOwned(id: string, asset: number, qty: number, tick: number) {
    if (!qty) return
    const units = zeros()
    units[asset] = qty
    if (!this.ledger.consume(id, units)) throw Error('Invalid preparation consumption')
    if (id === PLAYER) {
      if (!this.warehouse.consumeForOperations(asset, qty, tick)) throw Error('Preparation stock mismatch')
    } else this.markers.consume(id, asset, qty)
  }

  private prepare(id: string, tick: number) {
    const kit = drawPreparation(this.seed, id, Math.floor(tick / SUPPLY_INTERVAL))
    const consumed = zeros(), missing = zeros()
    const account = this.ledger.account(id)
    const initial = account.cash
    this.preparationMarketSpend = 0
    let emergencyValue = 0
    for (const [i, required] of kit.entries()) {
      if (!required) continue
      const reference = this.official.prices[i]
      this.stats.prepValue += required * reference
      const owned = Math.min(required, this.availableStock(id, i))
      this.consumeOwned(id, i, owned, tick)
      let remainder = required - owned
      if (remainder) {
        this.preparationBuyer = id
        try {
          const bought = this.place(id, 'buy', i, remainder, tick, Math.floor(reference * 140 / 100))
          remainder -= bought.filled
        } finally { this.preparationBuyer = null }
      }
      if (remainder) {
        const unitCost = Math.ceil(reference * 155 / 100)
        const supported = Math.min(remainder, Math.floor(account.cash / unitCost))
        emergencyValue += remainder * reference
        if (supported) {
          const units = zeros()
          units[i] = supported
          if (!this.ledger.transferCash(id, SYSTEM, supported * unitCost) ||
              !this.ledger.produce(SYSTEM, units) || !this.ledger.consume(SYSTEM, units)) throw Error('Emergency settlement failed')
        }
        remainder -= supported
        if (remainder && !this.ledger.transferCash(id, SYSTEM, account.cash)) throw Error('Emergency balance mismatch')
      }
      missing[i] = remainder
      consumed[i] = required - remainder
    }
    this.stats.emergencyValue += emergencyValue
    if (!missing.some(Boolean)) {
      const credit = Math.min(1200, Math.floor(this.preparationMarketSpend * 40 / 100), this.ledger.account(SYSTEM).cash)
      if (!this.ledger.transferCash(SYSTEM, id, credit)) throw Error('Preparation buyer rebate failed')
      this.stats.recycled += credit
    }
    this.emit({ type: 'PREPARATION', payload: { id, consumed: quantities(consumed), missing: quantities(missing),
      spent: initial - account.cash, emergency: emergencyValue } })
    return !missing.some(Boolean)
  }

  private attrition(id: string, tick: number) {
    if (!this.activeEvents.has('ATTRITION_SURGE')) return
    const asset = [3,4,0,1,2].find(i => this.availableStock(id, i) > 0)
    if (asset !== undefined) {
      this.consumeOwned(id, asset, 1, tick)
      this.stats.attritionUnits++
    }
    const amount = Math.min(1500, Math.floor(Math.max(0, this.ledger.account(id).cash - 6000) * 4 / 100))
    this.sealCash(id, amount, tick)
  }

  private supply(tick: number) {
    const shortage = this.activeEvents.get('SHORTAGE')?.assetId
    for (const id of this.calendar.locking(tick)) {
      const p = this.participants.get(id)!, npc = this.npcById.get(id)
      if (npc) {
        const account = this.ledger.account(id)
        const decision = shouldNpcParticipate(npc, tick + 4, { stock: account.stock, inventoryUsed: this.used(id),
          capacity: p.capacity, cash: account.cash, referencePrices: this.official.prices, wasCapacityRest: p.capacityRest })
        p.nextResting = !decision.participates
        p.capacityRest = decision.capacityRest
      }
      p.lockedRest = p.nextResting
    }
    for (const id of this.calendar.due(tick)) {
      const p = this.participants.get(id)!
      if (p.pending) { p.strategy = p.pending; p.pending = null }
      p.resting = p.lockedRest
      if (p.resting) {
        this.stats.restRounds++
        this.emit({ type: 'OPERATION_RESTED', payload: { id } })
        continue
      }
      if (!this.prepare(id, tick)) {
        this.stats.prepFailed++
        this.emit({ type: 'SUPPLY_DROP_SKIPPED', payload: { id, reason: 'INSUFFICIENT_PREPARATION' } })
        continue
      }
      this.stats.prepCompleted++
      this.attrition(id, tick)
      const draw = drawSupply(this.seed, p.id, Math.floor(tick / SUPPLY_INTERVAL), p.strategy, {
        shortageAsset: shortage ? assetIndex(shortage) : undefined,
      })
      const fits = p.id === PLAYER ? this.warehouse.clone().addBatch(draw) : sum(draw) <= this.npcSpace(p.id)
      if (!fits) {
        this.stats.skippedDrops++
        this.emit({ type: 'SUPPLY_DROP_SKIPPED', payload: { id: p.id, reason: 'WAREHOUSE_FULL' } })
        continue
      }
      if (!this.ledger.produce(p.id, draw)) throw Error('Supply counter overflow')
      if (p.id === PLAYER && !this.warehouse.addBatch(draw)) throw Error('Supply preflight mismatch')
      this.emit({ type: 'SUPPLY_DROP', payload: { id: p.id, goods: quantities(draw) } })
    }
  }

  private recovery(tick: number) {
    for (const order of this.ledger.orders(SYSTEM)) if (order.side === 'buy') this.cancel(SYSTEM, order.asset, order.id)
    let budget = Math.min(this.ledger.account(SYSTEM).cash, Math.floor(this.initialParticipantCash * 2 / 100))
    for (const [asset] of catalog.entries()) {
      const price = recoveryPrice(asset)
      const cash = this.ledger.account(SYSTEM).cash
      const cost = price + fee(price, this.taxBps)
      const qty = Math.min(recoveryQuantity(asset), Math.floor(Math.min(budget, cash) / cost))
      if (qty) {
        budget -= qty * cost
        this.place(SYSTEM, 'buy', asset, qty, tick, price, true)
      }
    }
  }

  private npcTick(tick: number) {
    // Compute the visible quote summary once per decision batch using the current market.
    let quotes = this.npcMarkets()
    for (const npc of this.scheduler.due(tick)) {
      const id = npc.id
      this.scheduler.reschedule(npc, tick)
      const account = this.ledger.account(id)
      const orders = this.ledger.orders(id)
      const offers = this.contacts.map(slot => ({ id: slot.id, remaining: slot.limit - (slot.used.get(id) ?? 0),
        recipe: barterRecipe(this.seed, slot.id, slot.cycle) }))
      const decision = decideNpc(npc, { tick, cash: account.cash, stock: account.stock, held: account.held,
        sellable: account.stock.map((qty, i) => qty - this.markers.blocked(id, i)),
        capacity: this.participants.get(id)!.capacity, taxBps: this.taxBps, markets: quotes, orders, offers })
      if (!decision) continue
      switch (decision.type) {
        case 'buy':
          this.place(id, 'buy', decision.asset, decision.qty, tick, decision.price)
          break
        case 'sell':
          this.sell(id, decision.asset, decision.qty, tick, decision.price)
          break
        case 'list': {
          const result = this.list(id, decision.asset, decision.qty, decision.price, tick).order
          if (decision.offAnchor && result?.id) this.oddOrders.add(result.id)
          break
        }
        case 'bid': {
          const qty = Math.min(decision.qty, this.npcSpace(id))
          if (qty) this.place(id, 'buy', decision.asset, qty, tick, decision.price, true)
          break
        }
        case 'cancel': this.cancel(id, decision.asset, decision.orderId); break
        case 'barter': this.barter(id, decision.id, tick); break
      }
      if (decision.type !== 'barter') {
        const updated = this.npcMarket(decision.asset)
        quotes = quotes.map((q, i) => i === decision.asset ? updated : q)
      }
    }
  }

  private npcMarket(asset: number) {
    const book = this.books[asset]
    let cleanAsk: number | null = null
    for (const ask of book.quotes('sell')) {
      if (ask.owner !== SYSTEM && !this.oddOrders.has(ask.id) && ask.price >= Math.floor(this.official.prices[asset] * 82 / 100)) {
        cleanAsk = ask.price
        break
      }
    }
    const participantBid = [...book.quotes('buy')].find(order => order.owner !== SYSTEM)?.price ?? null
    return { ask: book.best('sell'), cleanAsk, bid: book.best('buy'), participantBid, lastTrade: this.lastNatural[asset],
      officialPrice: this.official.prices[asset] }
  }

  private npcMarkets() { return this.books.map((_, a) => this.npcMarket(a)) }

  private endEvent(event: ActiveEvent) {
    this.activeEvents.delete(event.event)
    if (event.event === 'STATE_DUMP') for (const id of this.dumpOrders) this.cancel(SYSTEM, assetIndex(event.assetId!), id)
    this.emit({ type: 'EVENT_ENDED', payload: event })
  }

  private recycle(tick: number) {
    while (this.sequestration[0]?.until <= tick) {
      const { amount } = this.sequestration.shift()!
      if (!this.ledger.transferCash(SEALED, SYSTEM, amount)) throw Error('Invalid release')
    }
    if (tick % SUPPLY_INTERVAL) return
    if (!this.ledger.rebate(SYSTEM, this.ledger.taxPool)) throw Error('Public transfer failed')
    const available = this.participantCash()
    if (available * 100 < this.initialParticipantCash * 45) this.cashWarning++
    else this.cashWarning = 0
    if (this.cashWarning >= 2) this.recycling = true
    if (available * 100 >= this.initialParticipantCash * 55) this.recycling = false
    if (!this.recycling) return
    let budget = Math.floor(this.initialParticipantCash / 100)
    const treasury = this.ledger.account(SYSTEM)
    if (treasury.cash < budget && this.sequestration.length) {
      const sealed = this.sequestration[0]
      const extra = Math.min(budget - treasury.cash, sealed.amount)
      if (!this.ledger.transferCash(SEALED, SYSTEM, extra)) throw Error('Emergency release mismatch')
      sealed.amount -= extra
      if (!sealed.amount) this.sequestration.shift()
    }
    budget = Math.min(budget, treasury.cash)
    let moved = 0
    const candidates = [...this.participants.values()].filter(p => tick - p.lastRebate >= 48)
      .map(p => ({ p, cash: this.ledger.account(p.id).cash })).sort((a,b) => a.cash - b.cash)
    for (const { p, cash } of candidates) {
      if (!budget || cash >= 10_000) break
      const amount = Math.min(budget, 1000, 10_000 - cash)
      if (!this.ledger.transferCash(SYSTEM, p.id, amount)) throw Error('Recycling mismatch')
      budget -= amount
      moved += amount
      p.lastRebate = tick
    }
    if (moved) {
      this.stats.recycled += moved
      this.emit({ type: 'PUBLIC_REBATE', payload: { amount: moved } })
    }
  }

  step(tick: number, challenge: boolean) {
    this.markers.expire(tick)
    const final = challenge && tick === CHALLENGE_TICKS
    for (const event of this.activeEvents.values()) {
      if (tick >= event.endsAt || final) this.endEvent(event)
    }
    this.recycle(tick)
    if (final) {
      const row = this.leaderboard(tick).player
      this.emit({ type: 'CHALLENGE_ENDED', payload: { rank: row.rank, totalValue: row.totalValue } })
      return
    }
    for (const slot of this.contacts) if (tick === slot.nextTick) this.refresh(slot, tick)
    this.supply(tick)
    if (tick % SUPPLY_INTERVAL === 0) this.recovery(tick)
    this.npcTick(tick)
    if (tick % referenceInterval === 0) this.official.update(tick)
  }

  actor(id: string, tick: number) {
    const a = this.ledger.account(id)
    const p = this.participants.get(id)!
    return {
      cash: a.cash, locked: a.locked, stock: quantities(a.stock), strategy: p.strategy, pendingStrategy: p.pending,
      nextSupplyTick: this.calendar.nextTick(id, tick),
      resting: p.resting, nextResting: p.nextResting, restLockTick: this.calendar.nextTick(id, tick) - 4,
      lockedResting: tick >= this.calendar.nextTick(id, tick) - 4 ? p.lockedRest : null,
      sellable: quantities(catalog.map((_, i) => this.sellable(id, i, tick))),
      capacity: id === PLAYER ? this.warehouse.capacity : p.capacity,
      used: id === PLAYER ? this.warehouse.snapshot().totalQuotaUsed : this.used(id),
      orders: this.ledger.orders(id).map(({ id, asset, price, qty, bps }) =>
        ({ id, assetId: commodityIds[asset], price, qty, taxBps: bps, instanceIds: this.listed.get(id)?.slice() })),
    }
  }

  contactSnapshots(tick: number) {
    return this.contacts.map(slot => {
      const r = barterRecipe(this.seed, slot.id, slot.cycle)
      return { id: slot.id, revision: slot.revision, nextTick: slot.nextTick, remainingTicks: Math.max(0, slot.nextTick - tick),
        cashFee: r.cashFee, inputs: quantities(r.inputs), output: commodityIds[r.output],
        remaining: Object.fromEntries([...this.participants.keys()].map(id => [id, slot.limit - (slot.used.get(id) ?? 0)])) }
    })
  }

  standings(tick: number) {
    const bids = this.books.map(book => [...book.quotes('buy')])
    const rows = [...this.participants.keys()].map(id => {
      const account = this.ledger.account(id)
      let immediate = 0, floor = 0
      for (let asset = 0; asset < catalog.length; asset++) {
        const locked = id === PLAYER
          ? this.warehouse.availableForOperations(asset) - this.warehouse.itemsFor(asset, 200, tick).length
          : this.markers.blocked(id, asset)
        let qty = account.stock[asset] + account.held[asset] - locked
        for (const bid of bids[asset]) {
          if (!qty) break
          if (bid.owner === id) continue
          const fill = Math.min(bid.qty, qty)
          immediate += fill * (bid.price - fee(bid.price, this.taxBps))
          qty -= fill
        }
        floor += (qty + locked) * liquidationFloor(asset)
      }
      return { id, rank: 0, instantLiquidationValue: immediate, totalValue: account.cash + account.locked + immediate + floor }
    }).sort((a,b) => b.totalValue - a.totalValue || (a.id < b.id ? -1 : 1))
    rows.forEach((row, i) => { row.rank = i + 1 })
    return rows
  }

  leaderboard(tick: number) {
    const rows = this.standings(tick)
    const player = rows.find(r => r.id === PLAYER)!
    const ai = rows.find(r => r.id === AI) ?? null
    const nearby = rows.slice(Math.max(0, player.rank - 3), player.rank + 2)
    return { top: rows.slice(0, 10), player, ai, nearby, total: rows.length }
  }

  audit(tick: number) {
    const orders = this.books.flatMap(book => book.audit())
    this.ledger.audit(orders)
    const a = this.ledger.account(PLAYER)
    this.warehouse.audit(a.stock, a.held, tick)
    this.markers.audit(id => this.ledger.account(id).stock)
    if (this.ledger.account(SEALED).cash !== this.sequestration.reduce((n, lot) => n + lot.amount, 0))
      throw Error('Sealed public cash does not reconcile')
    const listedOrders = new Map(orders.filter(o => o.owner === PLAYER && o.side === 'sell').map(o => [o.id, o]))
    const seen = new Set<number>()
    for (const [id, ids] of this.listed) {
      const order = listedOrders.get(id)
      if (!order || order.qty !== ids.length) throw Error('Incorrect listing reservation')
      for (const item of ids) {
        const found = this.warehouse.find(item)
        if (seen.has(item) || !found || found.zone !== 'listed' || found.assetId !== commodityIds[order.asset]) throw Error('Invalid listed instance')
        seen.add(item)
      }
      listedOrders.delete(id)
    }
    if (listedOrders.size) throw Error('Order missing listed instances')
    for (const p of this.participants.values()) if (p.id !== PLAYER && this.npcSpace(p.id) < 0) throw Error('NPC storage exceeded')
  }

  replayState() {
    return [
      this.ledger.replayState(), this.books.map(book => [book.price, book.orders()]), this.warehouse.replayState(), [...this.listed],
      this.marketStats, this.lastNatural, this.stats, this.baseTaxBps, this.manualEventsTriggered, [...this.activeEvents.values()],
      this.npcs, [...this.participants.values()], this.contacts.map(c => ({ ...c, used: [...c.used] })), [...this.oddOrders],
      this.official.state(), this.markers.replayState(), this.listingFees, [...this.lastEvent], this.lastGlobalEvent,
      this.sequestration, [...this.dumpOrders], this.cashWarning, this.recycling,
    ]
  }
}
