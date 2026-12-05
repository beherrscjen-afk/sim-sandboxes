import { fee, type Ledger } from './ledger'
import { assets, type Comparison, type Distribution, type LogEvent, type Shock, type Stats } from './types'

export const basket = [1, 3, 6] as const
export const loot = basket.map((n) => 2 * n)

export function basketPrice(prices: readonly number[]) {
  return assets.reduce<number>((sum, a) => sum + basket[a] * prices[a], 0)
}

export function distribution(ledger: Ledger, prices: number[]): Distribution {
  const ranking = Array.from(ledger.accounts.keys(), (name) => ({
    name,
    nav: ledger.value(name, prices),
  })).sort((a, b) => b.nav - a.nav)
  const n = ranking.length
  const total = ranking.reduce((sum, a) => sum + a.nav, 0)
  // Multiplying NAV by rank can exceed the integer bound on total wealth.
  const differences = ranking.reduce((sum, a, i) => sum + BigInt(n - 2 * i - 1) * BigInt(a.nav), 0n)
  return {
    ranking,
    gini: total ? Number(differences) / (n * total) : null,
    bankruptcy: n ? ranking.filter((a) => a.nav === 0).length / n : null,
  }
}

const temporary = ['drop', 'tax', 'panic'] as const
const duration = 200
export class Conditions {
  readonly shocks: Record<Shock, number> = { mint: 0, drop: 0, tax: 0, panic: 0 }
  private until = { drop: 0, tax: 0, panic: 0 }
  private participants: string[]
  private issuance: number
  private cursor = 0

  constructor(
    private ledger: Ledger,
    private log: LogEvent,
  ) {
    this.participants = [...ledger.accounts.keys()].filter((id) => id !== 'player')
    this.issuance = Math.floor(ledger.money / 10)
  }

  get taxBps() {
    return 100 * 2 ** this.shocks.tax
  }

  winBps(tick: number) {
    const base = 5600 + Math.round(900 * Math.sin(tick / 23))
    return Math.floor(base / 2 ** this.shocks.drop)
  }

  get priceFactor() {
    return (1 + 0.1 * this.shocks.mint) * 1.04 ** this.shocks.drop * 0.9 ** this.shocks.panic
  }

  private distribute(amount: number, mint: boolean) {
    const n = this.participants.length
    // Preflight the whole tranche before crediting any individual account.
    if (!n || (mint ? !this.ledger.canMint(amount) : amount > this.ledger.taxPool)) return false
    const remainder = amount % n
    for (let i = 0; i < n; i++) {
      const owner = this.participants[(i + this.cursor) % n]
      const cash = Math.floor(amount / n) + Number(i < remainder)
      if (!cash) continue
      const ok = mint ? this.ledger.mint(owner, cash) : this.ledger.rebate(owner, cash)
      if (!ok) throw new Error('Public transfer failed')
    }
    this.cursor = (this.cursor + remainder) % n
    return true
  }

  shock(kind: Shock, tick: number, delta: 1 | -1 = 1) {
    if (!Object.hasOwn(this.shocks, kind) || (delta !== 1 && delta !== -1)) return
    if (!Number.isSafeInteger(tick) || tick < 0 || tick > Number.MAX_SAFE_INTEGER - duration) return
    const level = this.shocks[kind] + delta
    if (level < 0 || level > 3) {
      this.log({ kind:'shockLimit', shock:kind })
      return
    }
    if (kind === 'mint') {
      if (delta === 1) {
        if (!this.distribute(this.issuance, true)) {
          this.log({ kind: 'mintUnavailable' })
          return
        }
      } else if (!this.ledger.retire(this.participants, this.issuance)) {
        this.log({kind:'retireUnavailable'})
        return
      }
      this.shocks.mint = level
      this.log({ kind:'mint',amount:delta*this.issuance,level })
      return
    }
    this.shocks[kind] = level
    // Cooling leaves the existing expiry in place for any remaining layers.
    if (delta === 1) this.until[kind] = tick + duration
    this.log({ kind:'shockChanged',shock:kind,level,duration:level ? this.until[kind]-tick : 0 })
  }

  expire(tick: number) {
    for (const kind of temporary) {
      if (this.shocks[kind] && tick >= this.until[kind]) {
        this.shocks[kind] = 0
        this.log({kind:'shockExpired',shock:kind})
      }
    }
  }

  recycle(tick: number) {
    const amount = this.ledger.taxPool
    if (tick % 50 || !amount) return
    if (this.distribute(amount, false)) this.log({kind:'rebate',amount})
  }
}

// Inputs and payouts use whole currency units. The experiment owns no ledger
// accounts: neither strategy changes the live market or receives transfers.
export type Opportunity = { cost: number; payout: number; winBps: number }

export function opportunity(prices: number[], bps: number, winBps: number): Opportunity {
  const cost = basketPrice(prices.map((p) => p + fee(p, bps)))
  const payout = assets.reduce<number>((sum, a) => sum + loot[a] * (prices[a] - fee(prices[a], bps)), 0)
  return { cost, payout, winBps }
}

// p - (1-p)/b, where b = (payout-cost)/cost. Keep the division
// rational until converting the final stake to integer currency.
export function kellyStake(nav: number, { cost, payout, winBps }: Opportunity) {
  const edge = payout * winBps - cost * 10_000
  if (edge <= 0 || payout <= cost) return 0
  const target = (BigInt(nav) * BigInt(edge)) / BigInt((payout - cost) * 10_000)
  return Math.min(2 * cost, Number((BigInt(nav) * 15n) / 100n), Number(target))
}

const start = 100_000
const trials = 48
class Trial {
  nav = start
  peak = start
  drawdown = 0

  settle(stake: number, won: boolean, { payout, cost }: Opportunity) {
    const proceeds = won ? Number((BigInt(stake) * BigInt(payout)) / BigInt(cost)) : 0
    const nav = this.nav - stake + proceeds
    if (!Number.isSafeInteger(nav) || nav < 0) throw new Error('Invalid experiment NAV')
    this.nav = nav
    this.peak = Math.max(this.peak, this.nav)
    this.drawdown = Math.max(this.drawdown, (this.peak - this.nav) / this.peak)
  }
}

function stats(group: Trial[]): Stats {
  const sum = group.reduce((total, a) => total + BigInt(a.nav), 0n)
  return {
    nav: Number((sum + BigInt(trials / 2)) / BigInt(trials)),
    drawdown: group.reduce((total, a) => total + a.drawdown, 0) / trials,
    bankruptcy: group.filter((a) => a.nav === 0).length / trials,
  }
}

export class Experiment {
  private kelly = Array.from({ length: trials }, () => new Trial())
  private aggressive = Array.from({ length: trials }, () => new Trial())
  snapshot: Comparison = {
    kelly: stats(this.kelly),
    aggressive: stats(this.aggressive),
    history: [{ tick: 0, kelly: start, aggressive: start }],
  }

  constructor(private random: () => number) {}

  step(tick: number, o: Opportunity) {
    for (let i = 0; i < trials; i++) {
      const k = this.kelly[i],
        a = this.aggressive[i]
      // One draw per pair even when one portfolio skips or has no cash.
      const won = this.random() * 10_000 < o.winBps
      k.settle(kellyStake(k.nav, o), won, o)
      a.settle(Math.min(a.nav, 2 * o.cost), won, o)
    }
    const kelly = stats(this.kelly),
      aggressive = stats(this.aggressive)
    this.snapshot = {
      kelly,
      aggressive,
      history: [
        ...this.snapshot.history.slice(-499),
        { tick, kelly: kelly.nav, aggressive: aggressive.nav },
      ],
    }
  }
}
