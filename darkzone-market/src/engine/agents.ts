import { Ledger, fee } from './ledger'
import { OrderBook } from './orderBook'
import { Conditions, Experiment, basket, basketPrice, distribution, loot, opportunity } from './macro'
import {
  assets,
  type LogEvent,
  reference,
  type Asset,
  type Macro,
  type Player,
  type Shock,
  type Ticket,
  type Trade,
} from './types'

type Intent = { owner: string; ticket: Ticket }
const zero = () => [0, 0, 0]
const sides = ['buy', 'sell'] as const
const makerId = (a: Asset, i: number) => `maker-${a + 1}${i + 1}`
const makerTarget = basket.map((n) => 750 * n)
const traderCap = basket.map((n) => 32 * n)
const windowTicks = 100
const interventionDelay = 10

// Independent streams for quote/trader decisions, raids and the paired experiment.
function generator(seed: number) {
  let s = seed >>> 0
  return () => {
    s = (s + 0x6d2b79f5) >>> 0
    let x = Math.imul(s ^ (s >>> 15), s | 1)
    x ^= x + Math.imul(x ^ (x >>> 7), x | 61)
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296
  }
}

export class Raider {
  private sellingLoot = false
  constructor(readonly owner: string) {}

  decide(ledger: Ledger): Intent[] {
    const stock = ledger.account(this.owner).stock
    // Sell the previous haul before sourcing a new basket. Partially
    // purchased supplies remain in inventory until the basket is complete.
    if (this.sellingLoot && !stock.some((n) => n > 0)) this.sellingLoot = false
    const orders: Intent[] = []
    for (const asset of assets) {
      const qty = this.sellingLoot ? stock[asset] : basket[asset] - stock[asset]
      if (qty > 0)
        orders.push({
          owner: this.owner,
          ticket: { asset, qty, kind: 'market', side: this.sellingLoot ? 'sell' : 'buy' },
        })
    }
    return orders
  }

  depart(ledger: Ledger, random: () => number, winBps: number) {
    if (this.sellingLoot || !ledger.consume(this.owner, basket)) return null
    if (random() * 10_000 >= winBps) return false
    if (!ledger.produce(this.owner, loot)) throw new Error('Raid supply cap reached')
    this.sellingLoot = true
    return true
  }
}

export class Economy {
  readonly ledger = new Ledger(
    2_000_000,
    basket.map((n) => 100 * n),
  )
  readonly books: OrderBook[]
  private readonly conditions: Conditions
  private readonly experiment: Experiment
  private readonly random: () => number
  private readonly raidDraw: () => number
  private readonly raiders = Array.from({ length: 8 }, (_, i) => new Raider(`raider-${i + 1}`))
  private readonly traders = Array.from({ length: 8 }, (_, i) => ({
    owner: (i < 4 ? 'value-' : 'momentum-') + ((i % 4) + 1),
    momentum: i >= 4,
  }))
  private readonly startingNav: number
  private mark: number[] = [...reference]
  private trend = zero()
  private average: number[] = [...reference]
  private cpi = Array<number>(windowTicks + 1)
  private drought = assets.map(() => ({ buy: 0, sell: 0 }))

  constructor(
    seed: number,
    private log: LogEvent,
    trade: (asset: Asset, trade: Trade) => void,
  ) {
    this.random = generator(seed)
    this.raidDraw = generator(seed ^ 0x85ebca6b)
    this.experiment = new Experiment(generator(seed ^ 0xc2b2ae35))
    this.books = assets.map((a) => new OrderBook(a, this.ledger, reference[a], trade))
    for (const a of assets) {
      for (let i = 0; i < 2; i++) {
        const stock = zero()
        stock[a] = makerTarget[a]
        this.ledger.add(makerId(a, i), stock[a] * reference[a], stock)
      }
    }
    this.ledger.add('player', 1_000_000, [5, 20, 60])
    this.startingNav = this.ledger.value('player', reference)
    for (const { owner } of this.raiders) this.ledger.add(owner, 500_000, zero())
    for (const { owner } of this.traders)
      this.ledger.add(
        owner,
        300_000,
        basket.map((n) => 12 * n),
      )
    this.conditions = new Conditions(this.ledger, log)
    this.execute(this.quotes(0), 0)
    this.cpi[0] = basketPrice(reference)
  }

  get taxBps() {
    return this.conditions.taxBps
  }
  private prices() {
    return this.books.map((b) => b.price)
  }
  comparison() {
    return this.experiment.snapshot
  }
  distribution() {
    return distribution(this.ledger, this.prices())
  }
  shock(kind: Shock, tick: number, delta?: 1 | -1) {
    this.conditions.shock(kind, tick, delta)
  }
  begin(tick: number) {
    // Close the previous tick after any manual trades placed while paused.
    this.cpi[(tick - 1) % this.cpi.length] = basketPrice(this.prices())
    this.conditions.expire(tick)
  }

  private signals() {
    for (const a of assets) {
      const anchor = reference[a] * this.conditions.priceFactor
      this.trend[a] = 0.55 * this.trend[a] + this.random() + this.random() - 1
      const move = this.trend[a] * [0.007, 0.004, 0.0025][a]
      this.mark[a] = Math.max(
        reference[a] / 2,
        Math.min(reference[a] * 2, this.mark[a] * (1 + move) + 0.022 * (anchor - this.mark[a])),
      )
      this.average[a] += 0.13 * (this.books[a].price - this.average[a])
    }
  }

  private quotes(bias: number): Intent[] {
    const orders: Intent[] = []
    for (const a of assets) {
      const spacing = Math.max(1, Math.round(0.0008 * this.mark[a]))
      for (let i = 0; i < 2; i++) {
        const owner = makerId(a, i)
        const account = this.ledger.account(owner)
        // Include quotes expiring this tick. Manual fills may reduce these
        // budgets later, so every replacement still undergoes ledger checks.
        let cash = account.cash + account.locked
        let supply = account.stock[a] + account.held[a]
        const surplus = (supply - makerTarget[a]) / makerTarget[a]
        const skew = Math.tanh(5 * surplus) * spacing
        const center = Math.round(this.mark[a] * (1 + bias / 10_000) - skew)
        for (let level = 0; level < 5; level++) {
          const offset = (2 * level + 1 + i) * spacing
          for (const side of sides) {
            const price = center + (side === 'buy' ? -offset : offset)
            const cost = price + fee(price, this.taxBps)
            const desired = 2 * basket[a] + Math.floor(this.random() * 10 * basket[a])
            const qty = Math.min(desired, side === 'buy' ? Math.floor(cash / cost) : supply)
            if (qty === 0) continue
            if (side === 'buy') cash -= qty * cost
            else supply -= qty
            orders.push({ owner, ticket: { asset: a, kind: 'limit', side, price, qty } })
          }
        }
      }
    }
    return orders
  }

  private speculate(): Intent[] {
    const orders: Intent[] = []
    for (const asset of assets) {
      if (this.random() < 0.22) continue
      const { owner, momentum } = this.traders[Math.floor(this.random() * this.traders.length)]
      const account = this.ledger.account(owner)
      const held = account.stock[asset] + account.held[asset]
      const deviation = this.books[asset].price / this.average[asset] - 1
      const signal = (momentum ? 1 : -1) * Math.tanh(100 * deviation)
      const buyChance =
        0.5 +
        0.28 * signal +
        0.25 * (0.5 - held / traderCap[asset]) -
        0.03 * this.conditions.shocks.panic
      const canBuy = held < traderCap[asset] && account.cash >= this.mark[asset]
      const side = canBuy && (!held || this.random() < buyChance) ? 'buy' : 'sell'
      const qty = Math.min(
        side === 'buy' ? traderCap[asset] - held : held,
        1 + Math.floor(this.random() * 4 * basket[asset]),
      )
      if (qty) orders.push({ owner, ticket: { asset, side, kind: 'market', qty } })
    }
    return orders
  }

  private execute(orders: Intent[], tick: number) {
    for (const { owner, ticket } of orders) {
      this.books[ticket.asset].place(owner, ticket, this.taxBps, tick)
    }
  }

  private support() {
    for (const a of assets) {
      for (const side of sides) {
        const clock = this.drought[a]
        if (this.books[a].best(side) !== null) {
          clock[side] = 0
          continue
        }
        if (++clock[side] !== interventionDelay) continue
        const stock = zero()
        const cash = side === 'buy' ? Math.min(this.ledger.reserve, 30 * basket[a] * reference[a]) : 0
        if (side === 'sell') stock[a] = Math.min(this.ledger.publicStock[a], 30 * basket[a])
        if (!cash && !stock[a]) {
          this.log({kind:'drought',asset:a,side})
          continue
        }
        const owner = makerId(a, 0)
        if (!this.ledger.grant(owner, cash, stock)) throw new Error('Invalid reserve transfer')
        this.log({kind:'support',owner,asset:a,amount:cash||stock[a],side})
        clock[side] = 0
      }
    }
  }

  step(tick: number, bias: number, manual?: () => void) {
    this.signals()
    const raider = this.raiders[(tick - 1) % this.raiders.length]
    const quotes = this.quotes(bias)
    const active = [...this.speculate(), ...raider.decide(this.ledger)]
    manual?.()
    for (const book of this.books) book.expire(tick)
    this.execute(quotes, tick)
    this.execute(active, tick)
    const winBps = this.conditions.winBps(tick)
    const result = raider.depart(this.ledger, this.raidDraw, winBps)
    if (tick % 17 === 1 && result !== null) {
      this.log({kind:'raid',owner:raider.owner,won:result})
    }
    this.conditions.recycle(tick)
    this.support()
    const prices = this.prices()
    this.cpi[tick % this.cpi.length] = basketPrice(prices)
    if (tick % 8 === 0) this.experiment.step(tick, opportunity(prices, this.taxBps, winBps))
  }

  macro(tick: number): Macro {
    const l = this.ledger
    const prior = tick >= windowTicks ? this.cpi[(tick - windowTicks) % this.cpi.length] : 0
    let liquidity: Macro['liquidity'] = 'normal'
    for (const a of assets) {
      for (const side of sides) {
        if (this.books[a].best(side) !== null) continue
        if (liquidity === 'normal') liquidity = 'thin'
        if (this.drought[a][side] >= interventionDelay) liquidity = 'exhausted'
      }
    }
    return {
      shocks: { ...this.conditions.shocks },
      liquidity,
      inflation: prior ? basketPrice(this.prices()) / prior - 1 : null,
      money: l.money,
      taxes: l.taxes,
      recycled: l.taxes-l.taxPool,
      publicCash: l.publicCash,
      minted: l.minted,
      taxBps: this.taxBps,
      produced: [...l.produced],
      consumed: [...l.consumed],
      volume: [...l.traded],
    }
  }

  player(): Player {
    const a = this.ledger.account('player')
    const nav = this.ledger.value('player', this.prices())
    return {
      nav,
      pnl: nav - this.startingNav,
      cash: a.cash,
      locked: a.locked,
      stock: [...a.stock],
      reserved: [...a.held],
      orders: this.books.flatMap((b) =>
        b.orders('player').map(({ asset, side, id, qty, price }) => ({ asset, side, id, qty, price })),
      ),
    }
  }

  audit() {
    this.ledger.audit(this.books.flatMap((book) => book.audit()))
    for (const { owner } of this.traders) {
      const a = this.ledger.account(owner)
      if (assets.some((i) => a.stock[i] + a.held[i] > traderCap[i]))
        throw new Error('Trader position cap')
    }
  }
}
