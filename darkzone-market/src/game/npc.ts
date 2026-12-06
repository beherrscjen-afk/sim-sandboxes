import { catalog } from './catalog.js'
import {
  INITIAL_CASH, INITIAL_STOCK, LISTING_LIMIT, NPC_COUNT, keyedSeed, makeRandom, recoveryPrice,
  type BarterId, type BarterRecipe, type SupplyStrategy,
} from './rules.js'

export type NpcProfile = 'volume_seller' | 'barter_trader' | 'stockpiler' | 'bargain_hunter' | 'careless'
export type NpcState = {
  id: string
  profile: NpcProfile
  strategy: SupplyStrategy
  nextTick: number
  randomState: number
  restPreference: boolean
  /** Blended cash paid for a purchase. A zero entry uses the default reference cost. */
  cost: number[]
}
export type NpcMarket = Readonly<{
  ask: number | null
  cleanAsk: number | null
  bid: number | null
  lastTrade: number | null
  participantBid?: number | null
  officialPrice?: number
}>
export type NpcOrder = Readonly<{ asset: number; side: 'buy' | 'sell'; price: number; qty: number; id: number; tick: number }>
export type NpcOffer = Readonly<{ id: BarterId; remaining: number; recipe: BarterRecipe }>
export type NpcView = Readonly<{
  tick: number
  cash: number
  stock: readonly number[]
  held: readonly number[]
  sellable?: readonly number[]
  capacity: number
  taxBps: number
  markets: readonly NpcMarket[]
  orders: readonly NpcOrder[]
  offers: readonly NpcOffer[]
}>
type TradeAction = 'buy' | 'sell' | 'list' | 'bid'
type NpcTradeDecision = {
  [Action in TradeAction]: { type: Action; asset: number; qty: number; price: number; offAnchor?: boolean }
}[TradeAction]
type NpcBarterDecision = { type: 'barter'; id: BarterId }
export type NpcDecision = NpcTradeDecision | NpcBarterDecision | { type: 'cancel'; asset: number; orderId: number }

const cadence: Readonly<Record<NpcProfile, readonly [number, number]>> = {
  volume_seller: [10, 17],
  barter_trader: [11, 19],
  stockpiler: [14, 23],
  bargain_hunter: [9, 16],
  careless: [18, 29],
}
export const NPC_MIN_LISTING_AGE = 12

export function createNpcStates(seed: number, count = NPC_COUNT): NpcState[] {
  const carelessCount = Math.round(count * 0.04)
  const activeCount = count - carelessCount
  return Array.from({ length: count }, (_, index) => {
    const id = 'npc-' + (index + 1).toString().padStart(3, '0')
    const randomState = keyedSeed(seed, id, 0)
    const random = makeRandom(randomState)
    const profile = index >= activeCount ? 'careless'
      : (['volume_seller', 'barter_trader', 'stockpiler', 'bargain_hunter'] as const)[index % 4]
    const supplyRoll = random(100)
    const preferred: SupplyStrategy = supplyRoll < 72 ? 'bulk_scavenger'
      : supplyRoll < 96 ? 'balanced_runner' : 'high_value_hunter'
    return {
      id, profile, strategy: preferred, nextTick: 1 + random(cadence[profile][1]), randomState,
      restPreference: index % 8 === 2, cost: catalog.map(() => 0),
    }
  })
}

export const npcInitialCash = (state: NpcState) => state.profile === 'careless' ? 5_000 : INITIAL_CASH
export const npcInitialStock = (state: NpcState) => state.profile === 'careless' ? [1, 1, 1, 0, 0, 0, 0] : [...INITIAL_STOCK]

export class NpcScheduler {
  private readonly buckets = new Map<number, NpcState[]>()

  constructor(states: readonly NpcState[]) {
    for (const state of states) this.insert(state)
  }

  private insert(state: NpcState) {
    const bucket = this.buckets.get(state.nextTick)
    if (bucket) bucket.push(state)
    else this.buckets.set(state.nextTick, [state])
  }

  due(tick: number): readonly NpcState[] {
    const states = this.buckets.get(tick)
    if (!states) return []
    this.buckets.delete(tick)
    // Reconstructing the scheduler from actor checkpoints must produce the same turn order.
    return states.sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
  }

  reschedule(state: NpcState, tick: number) {
    const [min, max] = cadence[state.profile]
    const random = makeRandom(keyedSeed(state.randomState, 'schedule', tick))
    state.nextTick = tick + min + random(max - min + 1)
    this.insert(state)
  }
}

export function rememberNpcBuy(state: NpcState, asset: number, priorStock: number, qty: number, paidPerUnit: number) {
  if (qty <= 0) return
  const priorCost = state.cost[asset] || Math.floor(catalog[asset].referencePrice * 84 / 100)
  state.cost[asset] = Math.floor((priorStock * priorCost + qty * paidPerUnit) / (priorStock + qty))
}

const pct = (value: number, percent: number) => Math.floor(value * percent / 100)
const cashCost = (price: number, taxBps: number) => price + Math.ceil(price * taxBps / 10_000)
const stockCost = (state: NpcState, asset: number) => state.cost[asset] || pct(catalog[asset].referencePrice, 84)

function quoteAnchor(market: NpcMarket, asset: number) {
  const ref = market.officialPrice ?? catalog[asset].referencePrice
  // Ignore one-off extremes, including unusually cheap player listings.
  return [market.cleanAsk, market.lastTrade].find((p) => p !== null && p >= pct(ref, 80) && p <= pct(ref, 140)) ?? ref
}

function barterDecision(state: NpcState, view: NpcView, offset: number): NpcTradeDecision | NpcBarterDecision | null {
  for (let o = 0; o < view.offers.length; o++) {
    const offer = view.offers[(offset + o) % view.offers.length]
    const { inputs, output, cashFee } = offer.recipe
    if (!offer.remaining || cashFee > view.cash) continue
    const outputMarket = view.markets[output]
    const proceeds = pct(outputMarket.participantBid ?? quoteAnchor(outputMarket, output), 98)
    const cost = inputs.reduce((sum, count, asset) => {
      const price = view.markets[asset].ask ?? catalog[asset].referencePrice
      const held = Math.min(count, view.stock[asset])
      const currentBid = view.markets[asset].participantBid
      const reserve = state.restPreference ? 0 : asset === 1 ? 2 : asset < 4 ? 1 : 0
      const opportunityCost = currentBid === null || currentBid === undefined
        ? stockCost(state, asset)
        : Math.max(stockCost(state, asset), pct(currentBid, 98))
      const neededForPreparation = Math.min(held, Math.max(0, reserve + held - view.stock[asset]))
      return sum + held * opportunityCost + neededForPreparation * Math.max(0, price - opportunityCost) +
        (count - held) * cashCost(price, view.taxBps)
    }, cashFee)
    if (cost > proceeds && (cost > pct(proceeds, 105) || view.stock.reduce((sum, n) => sum + n, 0) < view.capacity * 0.8)) continue
    if (inputs.every((qty, i) => view.stock[i] >= qty)) return { type: 'barter', id: offer.id }
    for (let asset = 0; asset < inputs.length; asset++) {
      const missing = inputs[asset] - view.stock[asset]
      if (missing < 1 || missing > 2) continue
      const price = view.markets[asset].ask
      if (price !== null && price <= pct(catalog[asset].referencePrice, 105) &&
          !view.orders.some((order) => order.asset === asset && (order.side === 'buy' || order.price === price)) &&
          cashCost(price, view.taxBps) * missing <= view.cash) return { type: 'buy', asset, price, qty: missing }
    }
  }
  return null
}

export function decideNpc(state: NpcState, view: NpcView): NpcDecision | null {
  const random = makeRandom(keyedSeed(state.randomState, 'market', view.tick))
  const turn = random(100)
  if (turn < 22) return null
  const owned = view.stock.reduce((sum, n, i) => sum + n + view.held[i], 0)
  const sellable = view.sellable ?? view.stock
  const buyingRoom = view.capacity - owned
  const pressured = buyingRoom < 6 || (view.cash > 0 && view.cash < 8_000)
  const stale = view.orders.find((order) => {
    const age = view.tick - order.tick
    if (age < NPC_MIN_LISTING_AGE) return false
    const anchor = quoteAnchor(view.markets[order.asset], order.asset)
    return order.side === 'buy' ? age >= 38 && (order.price < pct(anchor, 96) || age >= 72)
      : age >= 84 || (age >= 26 && order.price > pct(anchor, 106))
  })
  if (stale && (pressured || view.orders.length >= LISTING_LIMIT || turn < 50))
    return { type: 'cancel', asset: stale.asset, orderId: stale.id }

  if ((state.profile === 'barter_trader' || turn < 31) && view.offers.length) {
    const decision = barterDecision(state, view, random(view.offers.length))
    if (decision?.type === 'barter' || (decision && buyingRoom >= decision.qty)) return decision
  }

  const preferredBuy = state.profile === 'volume_seller' ? 38 : state.profile === 'barter_trader' ? 58 : 67
  const commodityOffset = random(catalog.length)
  // A nearly full trader sometimes accepts the public clearing price to make
  // room for the next drop. Cap the clearance lot and require an actual bid.
  if ((buyingRoom <= 3 || (view.cash <= 8_000 && owned > 13)) && turn >= 68) {
    for (let o = 0; o < catalog.length; o++) {
      const asset = (commodityOffset + o) % catalog.length
      const price = view.markets[asset].bid
      const reserve = !state.restPreference && asset < 4 ? (asset === 1 ? 2 : 1) : 0
      const excess = Math.min(sellable[asset], view.stock[asset] - reserve)
      if (excess > 0 && price !== null && price >= recoveryPrice(asset)) {
        const qty = Math.min(excess, catalog[asset].tier === 3 || state.profile === 'careless' ? 1 : 3)
        return { type: 'sell', asset, price, qty }
      }
    }
  }
  if (!pressured && state.profile !== 'careless' && turn < preferredBuy + 22) {
    // Bid against a budget and a reference value. Holding a small speculative
    // position keeps room for new supplies and prevents unlimited recycling.
    for (let o = 0; o < catalog.length; o++) {
      const asset = (commodityOffset + o) % catalog.length
      const market = view.markets[asset]
      const ref = market.officialPrice ?? catalog[asset].referencePrice
      const { tier } = catalog[asset]
      const itemPosition = view.stock[asset] + view.held[asset]
      if (itemPosition >= (tier === 1 ? 10 : tier === 2 ? 5 : 2)) continue
      if (view.orders.some((order) => order.asset === asset && order.side === 'buy')) continue
      const ownAskIsBest = view.orders.some((order) => order.asset === asset && order.side === 'sell' && order.price === market.ask)
      const needed = asset < 5 && view.stock[asset] <= (asset < 3 ? 1 : 0)
      const speculative = asset >= 4 && state.profile === 'stockpiler'
      const ceiling = pct(ref, needed ? 103 + random(12) : speculative ? 94 + random(12)
        : (state.profile === 'barter_trader' ? 94 : 91) + random(11))
      const qty = tier === 3 ? 1 : 1 + random(2)
      if (market.ask !== null && !ownAskIsBest && market.ask <= ceiling &&
          cashCost(market.ask, view.taxBps) <= view.cash) {
        return { type: 'buy', asset, price: market.ask, qty: Math.min(qty, Math.floor(view.cash / cashCost(market.ask, view.taxBps))) }
      }
      if (view.orders.length >= LISTING_LIMIT || turn >= 54) continue
      const passiveCeiling = needed ? ceiling : Math.min(ceiling, pct(ref, 92 + random(6)))
      const nextBid = Math.min(passiveCeiling, market.ask === null ? passiveCeiling : market.ask - Math.max(1, pct(ref, 1)))
      if (nextBid > 0 && nextBid >= pct(ref, 87) && cashCost(nextBid, view.taxBps) <= view.cash)
        return { type: 'bid', asset, price: nextBid, qty: 1 }
    }
  }

  for (let o = 0; o < catalog.length; o++) {
    const asset = (commodityOffset + o) % catalog.length
    if (!sellable[asset] || view.orders.some((order) => order.asset === asset && order.side === 'sell')) continue
    const market = view.markets[asset]
    const ref = market.officialPrice ?? catalog[asset].referencePrice
    const { tier } = catalog[asset]
    const anchor = quoteAnchor(market, asset)
    const reserve = view.sellable && !state.restPreference && asset < 4 ? (asset === 1 ? 2 : 1) : 0
    const quantityAboveReserve = Math.min(sellable[asset], view.stock[asset] - reserve)
    if (quantityAboveReserve <= 0) continue
    const usefulInput = state.profile === 'barter_trader' && view.offers.some((offer) =>
      offer.remaining > 0 && offer.recipe.inputs[asset] >= view.stock[asset])
    if (!pressured && usefulInput) continue
    const excess = quantityAboveReserve >= (tier === 1 ? 4 : tier === 2 ? 2 : 1)
    const cashSale = view.sellable && excess && (pressured || (asset >= 4 && turn < 55))
    const sellerFloor = cashSale ? pct(ref, 88) : pressured ? pct(ref, 86) : Math.max(pct(ref, 90), pct(stockCost(state, asset), 103))
    const qty = Math.min(quantityAboveReserve, tier === 3 || state.profile === 'careless' ? 1 : 1 + random(pressured ? 5 : 3))
    if (market.bid !== null && market.bid >= sellerFloor && (pressured || turn < 52 || market.bid >= anchor))
      return { type: 'sell', asset, price: sellerFloor, qty }
    if (view.orders.length >= LISTING_LIMIT) return null
    if (state.profile === 'careless' && random(100) < 28) {
      const price = Math.max(1, pct(anchor, random(2) === 0 ? 80 + random(11) : 110 + random(16)))
      return { type: 'list', asset, price, qty: 1, offAnchor: true }
    }
    let price = anchor - (random(100) < 19 ? Math.max(1, Math.floor(anchor * 3 / 1000)) : 0)
    if (cashSale) price = Math.min(price, pct(ref, 96))
    // A resting sell sits above the bid. A sale into bids uses the explicit branch above.
    price = Math.max(price, sellerFloor, (market.bid ?? 0) + 1)
    return { type: 'list', asset, qty, price, offAnchor: false }
  }
  return null
}
