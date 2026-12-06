import { Ledger, fee } from '../engine/ledger.js'
import { OrderBook } from '../engine/orderBook.js'
import type { OrderReason, Receipt, Side, Trade } from '../engine/types.js'
import { catalog, commodityIds, assetIndex, type CommodityId } from './catalog.js'
import { Warehouse } from './warehouse.js'
import {
  barterIds, barterSlots, barterRecipe, CHALLENGE_TICKS, drawSupply, eventDuration, INITIAL_CASH,
  INITIAL_PUBLIC_CASH, INITIAL_STOCK, liquidationFloor, recoveryPrice, recoveryQuantity, rushPrice, rushQuantity, SUPPLY_INTERVAL,
  type BarterId, type EventId, type SupplyStrategy,
} from './rules.js'
import { createNpcStates, decideNpc, npcInitialCash, npcInitialStock, NpcScheduler, rememberNpcBuy, type NpcState } from './npc.js'
import type { ActionV1, ActiveEvent, ActorRole, CommandReceiptV1, Quantities, WorldEvent } from '../protocol/v1.js'

export const PLAYER = 'player'
export const AI = 'ai'
const SYSTEM = 'system_recovery'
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

type Participant = { id: string; capacity: number; strategy: SupplyStrategy; pending: SupplyStrategy | null }
type Contact = { id: BarterId; revision: number; cycle: number; nextTick: number; interval: number; limit: number; used: Map<string, number> }

export class TradingWorld {
  readonly ledger = new Ledger(0, zeros(), commodityIds.length)
  readonly books: OrderBook[]
  readonly participants = new Map<string, Participant>()
  readonly activeEvents = new Map<EventId, ActiveEvent>()
  readonly warehouse = new Warehouse()
  readonly stats = { barters: Object.fromEntries(barterIds.map(id => [id, 0])) as Record<BarterId, number>, skippedDrops: 0, expansions: 0 }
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
    this.addParticipant(PLAYER, 'balanced_runner')
    if (!this.warehouse.addBatch(participantStart)) throw Error('Invalid warehouse endowment')
    if (ai) this.addParticipant(AI, 'balanced_runner')
    for (const npc of this.npcs) this.addParticipant(npc.id, npc.strategy, npcInitialCash(npc), npcInitialStock(npc))
    this.books = catalog.map((item, index) => {
      const book = new OrderBook(index, this.ledger, item.referencePrice, (a, t) => this.onTrade(a, t))
      book.accepts = (maker, taker, qty) => {
        const buy = maker.side === 'buy' ? maker : taker
        return buy.id ? qty : Math.min(qty, this.buyCapacity(buy.owner, index, qty))
      }
      return book
    })
    this.seedOpeningOrders()
    this.recovery(0)
  }

  private addParticipant(id: string, strategy: SupplyStrategy, cash = INITIAL_CASH, stock: readonly number[] = participantStart) {
    this.participants.set(id, { id, strategy, pending: null, capacity: 50 })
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
    return this.activeEvents.has('TEMP_TAX') ? Math.min(800, this.baseTaxBps + 200) : this.baseTaxBps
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
    const draft = this.warehouse.clone()
    let count = 0
    while (count < Math.min(limit, 200) && draft.add(asset, 1)) count++
    return count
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
    const npc = this.npcById.get(buyer)
    if (npc) rememberNpcBuy(npc, asset, this.ledger.account(buyer).stock[asset] - qty, qty, price + buyTax / qty)
    if (buyer === PLAYER && !this.warehouse.add(asset, qty)) throw Error('Matched buy exceeded placement capacity')
    if (seller === PLAYER) {
      const orderId = side === 'buy' ? makerOrderId : takerOrderId
      if (orderId !== null) {
        const ids = side === 'buy' ? this.listed.get(orderId) : this.listingInFlight
        if (!ids || !this.warehouse.sold(ids.splice(0, qty))) throw Error('Lost listed instance')
        if (ids.length === 0) this.listed.delete(orderId)
      } else if (!this.warehouse.take(asset, qty)) throw Error('Matched sell exceeded free grid stock')
    }
    const system = buyer === SYSTEM
    if (system) {
      const units = zeros()
      units[asset] = qty
      if (!this.ledger.consume(SYSTEM, units)) throw Error('System recovery could not consume acquired stock')
    }
    const offAnchor = this.oddOrders.has(makerOrderId)
    if (offAnchor && !this.ledger.orders(seller).some(o => o.id === makerOrderId)) this.oddOrders.delete(makerOrderId)
    const stats = this.marketStats[asset]
    if (system) {
      stats.systemVolume += qty
      stats.lastSystemPrice = price
    } else {
      stats.price = price
      stats.low = Math.min(stats.low ?? price, price)
      stats.high = Math.max(stats.high ?? price, price)
      stats.naturalVolume += qty
      if (!offAnchor) this.lastNatural[asset] = price
    }
    const { tick: _tick, ...payload } = trade
    this.emit({ type: 'TRADE', payload: { ...payload, assetId: commodityIds[asset], system } })
    if (buyer !== SYSTEM) this.expand(buyer)
    this.expand(seller)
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
    return orderResult(this.books[asset].cancel(id, orderId))
  }

  private list(id: string, asset: number, qty: number, price: number, tick: number, instanceIds?: number[]): Result {
    if (this.ledger.orders(id).filter(o => o.side === 'sell').length >= listingsCap) return fail('orderCap')
    if (id !== PLAYER) return orderResult(this.place(id, 'sell', asset, qty, tick, price, true))
    const ids = instanceIds ? [...instanceIds] : this.warehouse.itemsFor(asset, qty)
    const originals = ids.map(item => this.warehouse.find(item)).filter(item => item !== undefined)
    if (ids.length !== qty || originals.length !== qty || originals.some(item => item.assetId !== commodityIds[asset]) ||
        !this.warehouse.list(ids)) return fail('stockShort')
    this.listingInFlight = ids
    const result = this.place(id, 'sell', asset, qty, tick, price, true)
    this.listingInFlight = null
    if (result.id) this.listed.set(result.id, ids)
    else if (ids.length && !this.warehouse.restoreListing(originals.filter(item => ids.includes(item.instanceId))))
      throw Error('Could not return unfilled listing')
    return orderResult(result)
  }

  private sell(id: string, asset: number, qty: number, tick: number, floor?: number): Result {
    const available = id === PLAYER ? this.warehouse.itemsFor(asset, qty).length : this.ledger.account(id).stock[asset]
    if (available < qty) {
      if (!available) return orderResult({ ok: false, filled: 0, remaining: qty, reason: 'stockShort' })
      const attempt = this.place(id, 'sell', asset, available, tick, floor)
      return orderResult({ ...attempt, remaining: qty - attempt.filled, reason: attempt.remaining ? attempt.reason : 'stockShort', cancelledRemainder: true })
    }
    return orderResult(this.place(id, 'sell', asset, qty, tick, floor))
  }

  private barter(id: string, offerId: BarterId, revision?: number): Result {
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
        if (inputs[asset] && !draft.take(asset, inputs[asset])) return fail('missingInputs')
      if (!draft.add(output, 1)) return fail('NO_PLACEMENT')
      if (!this.ledger.convert(id, inputs, result)) return fail('inventoryCapacity')
      for (let asset = 0; asset < inputs.length; asset++) if (inputs[asset]) this.warehouse.take(asset, inputs[asset])
      this.warehouse.add(output, 1)
    } else {
      if (this.npcSpace(id) + sum(inputs) < 1 || !this.ledger.convert(id, inputs, result)) return fail('inventoryCapacity')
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
    if (event !== 'TEMP_TAX' && !assetId) return fail('eventTargetRequired')
    if (event === 'RUSH_BUYOUT') {
      const asset = assetIndex(assetId!)
      const price = rushPrice(asset)
      const spendable = this.ledger.account(SYSTEM).cash
      if (spendable < price + fee(price, this.taxBps)) return fail('eventUnavailable')
    }
    const active = { event, assetId: event === 'TEMP_TAX' ? null : assetId!, endsAt: tick + eventDuration[event] }
    this.activeEvents.set(event, active)
    this.manualEventsTriggered = true
    this.emit({ type: 'EVENT_STARTED', payload: active })
    if (event === 'RUSH_BUYOUT') this.recovery(tick)
    return ok
  }

  execute(role: ActorRole, action: ActionV1, tick: number): Result {
    const id = role === 'player' ? PLAYER : AI
    if (role === 'ai' && (!this.participants.has(id) || !['BUY_NOW','SELL_NOW','LIST_ITEMS','CANCEL_LISTING','BARTER','SET_SUPPLY_STRATEGY'].includes(action.type)))
      return fail('forbidden')
    switch (action.type) {
      case 'BUY_NOW': return orderResult(this.place(id, 'buy', assetIndex(action.payload.assetId), action.payload.qty, tick, action.payload.priceLimit))
      case 'SELL_NOW': return this.sell(id, assetIndex(action.payload.assetId), action.payload.qty, tick, action.payload.priceLimit)
      case 'LIST_ITEMS': {
        const { assetId, qty, price, instanceIds } = action.payload
        return this.list(id, assetIndex(assetId), qty, price, tick, instanceIds)
      }
      case 'CANCEL_LISTING': return this.cancel(id, assetIndex(action.payload.assetId), action.payload.orderId)
      case 'BARTER': return this.barter(id, action.payload.offerId, action.payload.offerRevision)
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

  private supply(tick: number) {
    const surge = this.activeEvents.get('SUPPLY_SURGE')?.assetId
    const shortage = this.activeEvents.get('SHORTAGE')?.assetId
    for (const p of this.participants.values()) {
      if (p.pending) { p.strategy = p.pending; p.pending = null }
      const draw = drawSupply(this.seed, p.id, tick / SUPPLY_INTERVAL, p.strategy, {
        surgeAsset: surge ? assetIndex(surge) : undefined, shortageAsset: shortage ? assetIndex(shortage) : undefined,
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
    const rush = this.activeEvents.get('RUSH_BUYOUT')
    const rushAsset = rush?.assetId ? assetIndex(rush.assetId) : -1
    for (const order of this.ledger.orders(SYSTEM)) {
      if (order.asset === rushAsset && order.price > recoveryPrice(order.asset)) continue
      this.cancel(SYSTEM, order.asset, order.id)
    }
    const targets = rushAsset === -1 ? catalog.map((_, asset) => asset) : [rushAsset, ...catalog.map((_, asset) => asset).filter(a => a !== rushAsset)]
    for (const asset of targets) {
      if (this.ledger.orders(SYSTEM).some(o => o.asset === asset)) continue
      const isRush = asset === rushAsset
      const price = isRush ? rushPrice(asset) : recoveryPrice(asset)
      const cash = this.ledger.account(SYSTEM).cash
      const qty = Math.min(isRush ? rushQuantity(asset) : recoveryQuantity(asset), Math.floor(cash / (price + fee(price, this.taxBps))))
      if (qty) this.place(SYSTEM, 'buy', asset, qty, tick, price, true)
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
        case 'barter': this.barter(id, decision.id); break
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
      if (!this.oddOrders.has(ask.id) && ask.price >= Math.floor(catalog[asset].referencePrice * 82 / 100)) {
        cleanAsk = ask.price
        break
      }
    }
    return { ask: book.best('sell'), cleanAsk, bid: book.best('buy'), lastTrade: this.lastNatural[asset] }
  }

  private npcMarkets() { return this.books.map((_, a) => this.npcMarket(a)) }

  private endEvent(event: ActiveEvent) {
    this.activeEvents.delete(event.event)
    this.emit({ type: 'EVENT_ENDED', payload: event })
  }

  step(tick: number, challenge: boolean) {
    const final = challenge && tick === CHALLENGE_TICKS
    let refreshRecovery = false
    for (const event of this.activeEvents.values()) {
      if (tick >= event.endsAt || final || (event.event === 'RUSH_BUYOUT' && !this.ledger.orders(SYSTEM).some(o =>
        o.asset === assetIndex(event.assetId!) && o.price > recoveryPrice(o.asset)))) {
        this.endEvent(event)
        if (event.event === 'RUSH_BUYOUT') refreshRecovery = true
      }
    }
    if (final) {
      for (const order of this.ledger.orders(SYSTEM))
        if (order.price > recoveryPrice(order.asset)) this.cancel(SYSTEM, order.asset, order.id)
      const row = this.leaderboard().player
      this.emit({ type: 'CHALLENGE_ENDED', payload: { rank: row.rank, totalValue: row.totalValue } })
      return
    }
    for (const slot of this.contacts) if (tick === slot.nextTick) this.refresh(slot, tick)
    if (tick % SUPPLY_INTERVAL === 0) this.supply(tick)
    if (tick % 72 === 0 && !this.ledger.rebate(SYSTEM, this.ledger.taxPool)) throw Error('Public transfer failed')
    if (refreshRecovery || tick % SUPPLY_INTERVAL === 0) this.recovery(tick)
    this.npcTick(tick)
  }

  actor(id: string, tick: number) {
    const a = this.ledger.account(id)
    const p = this.participants.get(id)!
    return {
      cash: a.cash, locked: a.locked, stock: quantities(a.stock), strategy: p.strategy, pendingStrategy: p.pending,
      nextSupplyTick: (Math.floor(tick / SUPPLY_INTERVAL) + 1) * SUPPLY_INTERVAL,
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

  leaderboard() {
    const bids = this.books.map(book => [...book.quotes('buy')])
    const rows = [...this.participants.keys()].map(id => {
      const account = this.ledger.account(id)
      let immediate = 0, floor = 0
      for (let asset = 0; asset < catalog.length; asset++) {
        let qty = account.stock[asset] + account.held[asset]
        for (const bid of bids[asset]) {
          if (!qty) break
          if (bid.owner === id) continue
          const fill = Math.min(bid.qty, qty)
          immediate += fill * (bid.price - fee(bid.price, this.taxBps))
          qty -= fill
        }
        floor += qty * liquidationFloor(asset)
      }
      return { id, rank: 0, instantLiquidationValue: immediate, totalValue: account.cash + account.locked + immediate + floor }
    }).sort((a,b) => b.totalValue - a.totalValue || (a.id < b.id ? -1 : 1))
    rows.forEach((row, i) => { row.rank = i + 1 })
    const player = rows.find(r => r.id === PLAYER)!
    const ai = rows.find(r => r.id === AI) ?? null
    const nearby = rows.slice(Math.max(0, player.rank - 3), player.rank + 2)
    return { top: rows.slice(0, 10), player, ai, nearby, total: rows.length }
  }

  audit() {
    const orders = this.books.flatMap(book => book.audit())
    this.ledger.audit(orders)
    const a = this.ledger.account(PLAYER)
    this.warehouse.audit(a.stock, a.held)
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
    ]
  }
}
