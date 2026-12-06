import type { Asset, Level, OrderReason, Receipt, Side, Ticket, Trade } from './types.js'
import { fee, Ledger, PRICE_CAP, QTY_CAP, remainingTradeQty, type Order } from './ledger.js'
export { MAX_ORDERS, type Order } from './ledger.js'

const within = (n: number, cap: number) => Number.isSafeInteger(n) && n > 0 && n <= cap
const better = (side: Side, a: number, b: number) => (side === 'buy' ? a > b : a < b)
const reject = (reason: OrderReason, remaining = 0): Receipt => ({
  ok: false,
  filled: 0,
  remaining,
  reason,
})

export class OrderBook {
  readonly asset: Asset
  private ledger: Ledger
  private queues: Record<Side, Order[]> = { buy: [], sell: [] }
  readonly trades: Trade[] = []
  price: number
  version = 0
  onTrade?: (asset: Asset, trade: Trade) => void

  accepts?: (maker: Order, taker: Order, qty: number) => number

  constructor(
    asset: Asset,
    ledger: Ledger,
    initialPrice: number,
    onTrade?: (asset: Asset, trade: Trade) => void,
  ) {
    if (!ledger.hasAsset(asset) || !within(initialPrice, PRICE_CAP)) throw Error('Invalid market')
    this.asset = asset
    this.ledger = ledger
    this.price = initialPrice
    this.onTrade = onTrade
  }

  best(side: Side) {
    return this.queues[side][0]?.price ?? null
  }

  maxOrderQty(owner: string, ticket: Omit<Ticket, 'qty'>, bps: number) {
    const { asset, side, kind, price = 0 } = ticket
    if (
      asset !== this.asset ||
      !this.ledger.accounts.has(owner) ||
      !['buy', 'sell'].includes(side) ||
      !['market', 'limit'].includes(kind) ||
      !Number.isSafeInteger(bps) ||
      bps < 0 ||
      bps >= 10_000 ||
      (kind === 'limit' && !within(price, PRICE_CAP))
    )
      return 0

    const account = this.ledger.account(owner)
    if (kind === 'limit') {
      if (!this.ledger.canReserve(owner)) return 0
      return Math.min(QTY_CAP, side === 'sell' ? account.stock[asset] :
        Math.floor(account.cash / (price + fee(price, bps))))
    }

    // Walk the actual queue in matching order, including levels below the UI's top five.
    const buying = side === 'buy'
    const capacity = Math.min(QTY_CAP, buying ? QTY_CAP : account.stock[asset])
    let funds = account.cash
    let taxes = this.ledger.taxes
    let volume = this.ledger.traded[asset]
    let qty = 0
    for (const maker of this.queues[buying ? 'sell' : 'buy']) {
      if (maker.owner === owner || qty === capacity) break
      const takerFee = fee(maker.price, bps)
      const cost = maker.price + takerFee
      const unitTax = takerFee + fee(maker.price, maker.bps)
      const units = Math.min(maker.qty, capacity - qty, buying ? Math.floor(funds / cost) : capacity,
        remainingTradeQty(taxes, volume, unitTax))
      taxes += units * unitTax
      volume += units
      if (buying) funds -= units * cost
      qty += units
      if (units < maker.qty) break
    }
    return qty
  }

  audit() {
    const bestBid = this.best('buy')
    const bestAsk = this.best('sell')
    if (bestBid !== null && bestAsk !== null && bestBid >= bestAsk) throw Error('Crossed book')
    for (const side of ['buy', 'sell'] as const) {
      let previous: Order | undefined
      for (const order of this.queues[side]) {
        if (order.asset !== this.asset || order.side !== side || !within(order.qty, QTY_CAP) ||
            !within(order.price, PRICE_CAP) || !Number.isSafeInteger(order.id) || order.id < 1 ||
            (previous && (better(side, order.price, previous.price) ||
              (order.price === previous.price && order.id <= previous.id)))) {
          throw Error('Invalid resting order or priority')
        }
        previous = order
      }
    }
    return this.orders()
  }

  orders(owner?: string) {
    const result: Order[] = []
    for (const queue of [this.queues.buy, this.queues.sell]) {
      for (const order of queue) {
        if (owner === undefined || owner === order.owner) result.push({ ...order })
      }
    }
    return result
  }

  depth(side: Side, limit = 5) {
    const result: Level[] = []
    for (const { price, qty } of this.queues[side]) {
      const last = result[result.length - 1]
      if (last?.price === price) last.qty += qty
      else if (result.length < limit) result.push({ price, qty })
      else break
    }
    return result
  }

  place(owner: string, ticket: Ticket, bps: number, tick: number, marketPriceLimit?: number): Receipt {
    const { side, asset, kind, qty } = ticket
    if (!within(qty, QTY_CAP))
      return reject('invalidQty', Number.isSafeInteger(qty) && qty >= 0 ? qty : 0)
    if (this.asset !== asset || !['buy', 'sell'].includes(side) || !['market', 'limit'].includes(kind))
      return reject('invalidTicket', qty)
    if (!this.ledger.accounts.has(owner)) return reject('unknownOwner', qty)
    if (
      !Number.isSafeInteger(bps) ||
      bps < 0 ||
      bps >= 10_000 ||
      !Number.isSafeInteger(tick) ||
      tick < 0
    )
      return reject('invalidTimeTax', qty)
    const limit = kind === 'limit'
    const price = limit ? (ticket.price ?? 0) : 0
    if (limit && !within(price, PRICE_CAP)) return reject('invalidPrice', qty)
    const order: Order = { id: 0, asset, owner, side, price, qty, bps, tick }
    if (limit) {
      const error = this.ledger.lock(order)
      if (error) return reject(error, qty)
    }

    const opposing = this.queues[side === 'buy' ? 'sell' : 'buy']
    let stop: OrderReason | undefined
    while (order.qty && opposing.length) {
      const maker = opposing[0]
      if (limit && better(side, maker.price, price)) break
      if (!limit && marketPriceLimit !== undefined && better(side, maker.price, marketPriceLimit)) {
        stop = 'priceLimit'
        break
      }
      if (maker.owner === owner) {
        stop = 'selfTrade'
        break
      }
      const capacity = this.accepts?.(maker, order, Math.min(maker.qty, order.qty))
      if (capacity === 0) {
        stop = 'warehouseFull'
        break
      }
      const amount = this.ledger.settle(maker, order, capacity)
      if (typeof amount === 'string') {
        stop = amount
        break
      }
      if (!maker.qty) opposing.shift()
      const previousPrice = this.price
      this.price = maker.price
      const trade = { tick, side, price: maker.price, qty: amount, previousPrice,
        makerOrderId: maker.id, takerOrderId: order.id || null,
        buyer: maker.side === 'buy' ? maker.owner : owner, seller: maker.side === 'sell' ? maker.owner : owner,
        buyTax: fee(maker.price, maker.side === 'buy' ? maker.bps : bps) * amount,
        sellTax: fee(maker.price, maker.side === 'sell' ? maker.bps : bps) * amount }
      if (this.trades.length === 100) this.trades.shift()
      this.trades.push(trade)
      this.version++
      this.onTrade?.(asset, trade)
    }

    const remaining = order.qty
    const filled = qty - remaining
    if (!remaining) return { ok: true, filled, remaining, reason: 'filled' }
    if (limit && !stop) {
      const queue = this.queues[side]
      // Insert past equal prices. IDs are allocated monotonically by the shared ledger.
      const index = queue.findIndex((o) => better(side, price, o.price))
      queue.splice(index < 0 ? queue.length : index, 0, order)
      this.version++
      return {
        ok: true,
        filled,
        remaining,
        id: order.id,
        reason: filled ? 'partialRest' : 'rested',
      }
    }
    this.ledger.release(order)
    return { ok: filled > 0, filled, remaining, reason: stop ?? 'emptyBook', cancelledRemainder: true }
  }

  quotes(side: Side): Iterable<Readonly<Order>> {
    return this.queues[side]
  }

  cancel(owner: string, id: number): Receipt {
    for (const queue of [this.queues.buy, this.queues.sell]) {
      const index = queue.findIndex((o) => o.id === id && o.owner === owner)
      if (index < 0) continue
      const [order] = queue.splice(index, 1)
      const remaining = order.qty
      this.ledger.release(order)
      this.version++
      return { ok: true, filled: 0, remaining, reason: 'cancelled' }
    }
    return reject('noOrder')
  }

  expire(beforeTick: number, exceptOwner = 'player') {
    for (const queue of [this.queues.buy, this.queues.sell]) {
      for (let i = queue.length - 1; i >= 0; i--) {
        const order = queue[i]
        if (order.tick >= beforeTick || order.owner === exceptOwner) continue
        queue.splice(i, 1)
        this.ledger.release(order)
        this.version++
      }
    }
  }
}
