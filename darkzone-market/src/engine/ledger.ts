import type { Asset, OrderReason, Side } from './types.js'

// Supply caps make even the entire world's mark-to-market value a safe integer.
const CASH_CAP = 1e15
const STOCK_CAP = 1e9
export const PRICE_CAP = 1e6
export const QTY_CAP = 1e6
export const MAX_ORDERS = 24
// With up to eight assets, CASH_CAP + 8 * STOCK_CAP * PRICE_CAP is safe.
const DEFAULT_ASSET_COUNT = 3
const natural = (n: number) => Number.isSafeInteger(n) && n >= 0

// Round per unit, so partitioning a fill cannot invalidate the reservation.
export const fee = (price: number, bps: number) => Math.ceil((price * bps) / 10_000)
export const remainingTradeQty = (taxes: number, volume: number, unitTax: number) =>
  Math.min(Number.MAX_SAFE_INTEGER - volume,
    unitTax ? Math.floor((Number.MAX_SAFE_INTEGER - taxes) / unitTax) : Number.MAX_SAFE_INTEGER)

export interface Account {
  cash: number
  locked: number
  stock: number[]
  held: number[]
}

export interface Order {
  id: number
  asset: Asset
  owner: string
  side: Side
  price: number
  qty: number
  bps: number
  tick: number
}
const cost = (o: Order) => o.price + fee(o.price, o.bps)

export class Ledger {
  readonly accounts = new Map<string, Account>()
  private readonly reservations = new Map<string, Set<Order>>()
  private sequence = 0
  private initialMoney: number
  private initialStock: number[]
  readonly publicStock: number[]
  private readonly assets: readonly number[]
  readonly produced: number[]
  readonly consumed: number[]
  readonly traded: number[]
  reserve: number
  taxes = 0
  taxPool = 0
  minted = 0

  constructor(cash = 0, stock: readonly number[] = [0, 0, 0], assetCount = DEFAULT_ASSET_COUNT) {
    if (!natural(assetCount) || assetCount < 1 || assetCount > 8) throw Error('Invalid asset count')
    this.assets = Array.from({ length: assetCount }, (_, index) => index)
    this.produced = this.zero()
    this.consumed = this.zero()
    this.traded = this.zero()
    if (!natural(cash) || cash > CASH_CAP || !this.basket(stock)) throw Error('Invalid reserve')
    this.initialMoney = this.reserve = cash
    this.initialStock = [...stock]
    this.publicStock = [...stock]
  }

  hasAsset(index: number) {
    return natural(index) && index < this.assets.length
  }
  private zero() {
    return this.assets.map(() => 0)
  }
  private basket(items: readonly number[]) {
    return items.length === this.assets.length && this.assets.every((i) => natural(items[i]) && items[i] <= STOCK_CAP)
  }

  get money() {
    return this.initialMoney + this.minted
  }
  get publicCash() {
    return this.reserve + this.taxPool
  }
  private supply(i: number) {
    return this.initialStock[i] + (this.produced[i] - this.consumed[i])
  }

  add(owner: string, cash: number, stock: readonly number[]) {
    if (
      this.accounts.has(owner) ||
      !natural(cash) ||
      cash > CASH_CAP - this.money ||
      !this.basket(stock) ||
      this.assets.some(
        (i) => stock[i] > STOCK_CAP - this.supply(i) || stock[i] > STOCK_CAP - this.initialStock[i],
      )
    )
      throw Error('Invalid endowment')
    this.accounts.set(owner, { cash, locked: 0, stock: [...stock], held: this.zero() })
    this.reservations.set(owner, new Set())
    this.initialMoney += cash
    for (const i of this.assets) this.initialStock[i] += stock[i]
  }

  account(owner: string) {
    const account = this.accounts.get(owner)
    if (!account) throw Error('Unknown account: ' + owner)
    return account
  }

  value(owner: string, prices: readonly number[]) {
    const a = this.account(owner)
    let nav = a.cash + a.locked
    for (const i of this.assets) {
      if (!natural(prices[i]) || prices[i] > PRICE_CAP) throw Error('Invalid valuation price')
      nav += prices[i] * (a.stock[i] + a.held[i])
    }
    return nav
  }

  replayState() {
    return [this.sequence, this.initialMoney, this.initialStock, this.reserve, this.taxPool, this.publicStock,
      this.produced, this.consumed, this.traded, this.taxes, this.minted, [...this.accounts.entries()]]
  }

  canMint(cash: number) {
    return natural(cash) && cash <= CASH_CAP - this.money
  }

  mint(owner: string, cash: number) {
    if (!this.canMint(cash)) return false
    this.account(owner).cash += cash
    this.minted += cash
    return true
  }

  canReserve(owner: string) {
    return this.reservations.get(owner)!.size < MAX_ORDERS && natural(this.sequence + 1)
  }

  orders(owner: string): readonly Readonly<Order>[] {
    return Array.from(this.reservations.get(owner) ?? [])
  }

  payPublic(owner: string, amount: number) {
    const account = this.account(owner)
    if (!natural(amount) || amount > account.cash) return false
    account.cash -= amount
    this.taxPool += amount
    return true
  }

  transferCash(from: string, to: string, amount: number) {
    const debit = this.account(from)
    const credit = this.account(to)
    if (!natural(amount) || amount > debit.cash) return false
    debit.cash -= amount
    credit.cash += amount
    return true
  }

  // Retire a complete tranche using free agent cash only. Preflight keeps a rejected
  // contraction atomic. Per-account shares are proportional, with integer remainders.
  retire(owners: readonly string[], amount: number) {
    const accounts = [...new Set(owners)].map(id => this.account(id))
    const available = accounts.reduce((sum, account) => sum + account.cash, 0)
    if (!natural(amount) || amount > this.minted || amount > available) return false
    if (!amount) return true
    let remaining = amount
    let pool = available
    for (const account of accounts) {
      if (!pool) break
      const share = Number(BigInt(remaining) * BigInt(account.cash) / BigInt(pool))
      pool -= account.cash
      remaining -= share
      account.cash -= share
    }
    this.minted -= amount
    return true
  }

  rebate(owner: string, cash: number) {
    if (!natural(cash) || cash > this.taxPool) return false
    this.account(owner).cash += cash
    this.taxPool -= cash
    return true
  }

  grant(owner: string, cash: number, stock: readonly number[]) {
    if (
      !natural(cash) ||
      cash > this.reserve ||
      !this.basket(stock) ||
      this.assets.some((i) => stock[i] > this.publicStock[i])
    )
      return false
    const a = this.account(owner)
    this.reserve -= cash
    a.cash += cash
    for (const i of this.assets) {
      this.publicStock[i] -= stock[i]
      a.stock[i] += stock[i]
    }
    return true
  }

  canConsume(owner: string, stock: readonly number[]) {
    const a = this.account(owner)
    return this.basket(stock) &&
      this.assets.every((i) => stock[i] <= a.stock[i] && natural(this.consumed[i] + stock[i]))
  }

  consume(owner: string, stock: readonly number[]) {
    return this.convert(owner, stock, this.zero())
  }

  produce(owner: string, stock: readonly number[]) {
    return this.convert(owner, this.zero(), stock)
  }

  convert(owner: string, inputs: readonly number[], outputs: readonly number[]) {
    const a = this.account(owner)
    if (
      !this.canConsume(owner, inputs) || !this.basket(outputs) ||
      this.assets.some((i) => outputs[i] > STOCK_CAP - (this.supply(i) - inputs[i]) ||
        !natural(this.produced[i] + outputs[i]))
    )
      return false
    for (const i of this.assets) {
      a.stock[i] += outputs[i] - inputs[i]
      this.consumed[i] += inputs[i]
      this.produced[i] += outputs[i]
    }
    return true
  }

  // Only validated limit orders enter this set. Market orders draw free
  // balances atomically at each maker price and never leave a reservation.
  lock(o: Order): OrderReason | null {
    const a = this.account(o.owner)
    const active = this.reservations.get(o.owner)!
    if (active.size >= MAX_ORDERS) return 'orderCap'
    if (!natural(this.sequence + 1)) return 'idCap'
    if (o.side === 'buy') {
      const amount = cost(o) * o.qty
      if (amount > a.cash) return 'cashShort'
      a.cash -= amount
      a.locked += amount
    } else {
      if (o.qty > a.stock[o.asset]) return 'stockShort'
      a.stock[o.asset] -= o.qty
      a.held[o.asset] += o.qty
    }
    o.id = ++this.sequence
    active.add(o)
    return null
  }

  release(o: Order, qty = o.qty) {
    if (o.id) {
      const a = this.account(o.owner)
      if (o.side === 'buy') {
        const amount = cost(o) * qty
        a.locked -= amount
        a.cash += amount
      } else {
        a.held[o.asset] -= qty
        a.stock[o.asset] += qty
      }
      if (qty === o.qty) this.reservations.get(o.owner)!.delete(o)
    }
    o.qty -= qty
  }

  settle(maker: Order, taker: Order, capacity = Number.MAX_SAFE_INTEGER): number | OrderReason {
    const buy = maker.side === 'buy' ? maker : taker
    const sell = maker.side === 'sell' ? maker : taker
    const buyer = this.account(buy.owner)
    const seller = this.account(sell.owner)
    const { price, asset } = maker
    const paid = price + fee(price, buy.bps)
    const received = price - fee(price, sell.bps)
    let qty = Math.min(buy.qty, sell.qty, capacity)
    if (!buy.id) qty = Math.min(qty, Math.floor(buyer.cash / paid))
    if (!sell.id) qty = Math.min(qty, seller.stock[asset])
    if (!qty) return !buy.id ? 'cashShort' : 'stockShort'
    const unitTax = paid - received
    qty = Math.min(qty, remainingTradeQty(this.taxes, this.traded[asset], unitTax))
    if (qty <= 0) return 'volumeCap'
    const taxes = unitTax * qty

    // Releasing the full bid reservation before paying returns price improvement.
    this.release(buy, qty)
    this.release(sell, qty)
    buyer.cash -= paid * qty
    buyer.stock[asset] += qty
    seller.stock[asset] -= qty
    seller.cash += received * qty
    this.taxes += taxes
    this.taxPool += taxes
    this.traded[asset] += qty
    return qty
  }

  audit(restingOrders?: readonly Order[]) {
    let total = this.publicCash
    const inventory = [...this.publicStock]
    const ordersById = restingOrders && new Map(restingOrders.map((order) => [order.id, order]))
    if (ordersById && ordersById.size !== restingOrders!.length) throw Error('Duplicate resting ID')
    if (
      ![
        this.reserve,
        this.taxPool,
        this.taxes,
        this.minted,
        ...this.produced,
        ...this.consumed,
        ...this.traded,
      ].every(natural) ||
      !this.basket(inventory)
    )
      throw Error('Public balances')
    for (const [owner, a] of this.accounts) {
      const active = this.reservations.get(owner)!
      let locked = 0
      const held = this.zero()
      for (const o of active) {
        if (ordersById) {
          const order = ordersById.get(o.id)
          if (!order || order.owner !== owner || order.asset !== o.asset || order.side !== o.side ||
              order.qty !== o.qty || order.price !== o.price || order.bps !== o.bps || order.tick !== o.tick) {
            throw Error('Reservation disagrees with resting order: ' + o.id)
          }
          ordersById.delete(o.id)
        }
        if (o.side === 'buy') locked += cost(o) * o.qty
        else held[o.asset] += o.qty
      }
      if (active.size > MAX_ORDERS || a.locked !== locked || !natural(a.cash) || !natural(a.locked))
        throw Error('Cash or order count: ' + owner)
      total += a.cash + a.locked
      for (const i of this.assets) {
        if (a.held[i] !== held[i] || !natural(a.stock[i]) || !natural(a.held[i]))
          throw Error('Inventory: ' + owner)
        inventory[i] += a.stock[i] + a.held[i]
      }
    }
    if (ordersById?.size) throw Error('Resting orders without reservations')
    if (total !== this.money || this.assets.some((i) => inventory[i] !== this.supply(i)))
      throw Error('Supply mismatch')
  }
}
