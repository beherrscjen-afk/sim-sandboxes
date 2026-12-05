import test from 'node:test'
import assert from 'node:assert/strict'
import { Economy, Raider } from '../src/engine/agents'
import { Ledger } from '../src/engine/ledger'
import { OrderBook } from '../src/engine/orderBook'
import {
  basket,
  basketPrice,
  distribution,
  Experiment,
  kellyStake,
  loot,
  opportunity,
} from '../src/engine/macro'
import { assets, reference, type EventMessage } from '../src/engine/types'

const idle = () => {}
function tick(e: Economy, t: number) {
  e.begin(t)
  e.step(t, 0)
  e.audit()
}

test('raids wait for market supplies, charge once and never reuse loot as supplies', () => {
  const l = new Ledger()
  const r = new Raider('raid')
  l.add('raid', 100_000, [0, 0, 0])
  l.add('source', 0, loot)
  const books = assets.map((a) => new OrderBook(a, l, reference[a]))
  for (const asset of assets) {
    books[asset].place(
      'source',
      {
        kind: 'limit',
        asset,
        side: 'sell',
        price: reference[asset],
        qty: loot[asset],
      },
      100,
      0,
    )
  }
  const supply = (limit = 3) => {
    for (const { owner, ticket } of r.decide(l).slice(0, limit)) {
      assert.equal(books[ticket.asset].place(owner, ticket, 100, 1).filled, ticket.qty)
    }
  }
  let draws = 0
  const draw = () => {
    draws++
    return 0.5
  }
  supply(1)
  assert.equal(r.depart(l, draw, 10_000), null)
  assert.equal(draws, 0)
  supply()
  const { cost } = opportunity([...reference], 100, 5000)
  assert.equal(r.depart(l, draw, 0), false)
  assert.equal(l.account('raid').cash, 100_000 - cost)
  assert.deepEqual(l.produced, [0, 0, 0])
  assert.deepEqual(l.consumed, basket)
  supply()
  assert.equal(r.depart(l, draw, 10_000), true)
  assert.equal(l.account('raid').cash, 100_000 - 2 * cost)
  assert.deepEqual(l.produced, loot)
  assert.deepEqual(l.consumed, loot)
  assert.ok(r.decide(l).every((x) => x.ticket.side === 'sell'))
  assert.equal(r.depart(l, draw, 10_000), null)
  assert.equal(draws, 2)
  l.audit()
})

test('Kelly uses net odds, abstention, an integer floor and both stake caps', () => {
  const offer = { cost: 10_000, payout: 20_000, winBps: 5300 }
  assert.equal(kellyStake(100_009, offer), 6000)
  assert.equal(kellyStake(100_000, { ...offer, winBps: 9000 }), 15_000)
  assert.equal(kellyStake(900_000, offer), 20_000)
  assert.equal(kellyStake(100_000, { ...offer, winBps: 5000 }), 0)
  assert.equal(kellyStake(100_000, { ...offer, payout: offer.cost }), 0)
  assert.equal(kellyStake(100_000, opportunity([...reference], 800, 5300)), 0)
})

test('one outcome per pair, independent peaks and absorbing ruin with no rescue', () => {
  let draws = 0
  const exp = new Experiment(() => {
    draws++
    return draws <= 48 ? 0.9 : 0.1
  })
  const offer = { cost: 50_000, payout: 100_000, winBps: 6000 }
  exp.step(8, offer)
  const first = exp.snapshot
  assert.equal(draws, 48)
  assert.equal(first.kelly.nav, 85_000)
  assert.ok(Math.abs(first.kelly.drawdown! - 0.15) < 1e-12)
  assert.deepEqual(first.aggressive, { nav: 0, drawdown: 1, bankruptcy: 1 })
  exp.step(16, offer)
  assert.equal(draws, 96)
  assert.equal(exp.snapshot.kelly.nav, 97_750)
  assert.equal(exp.snapshot.kelly.drawdown, first.kelly.drawdown)
  assert.equal(exp.snapshot.aggressive.nav, 0)
  assert.equal(first.history.length, 2)
})

test('finite public stock intervenes after ten empty ticks, then shortage persists without halting', () => {
  const events: EventMessage[] = []
  const e = new Economy(1, (message) => events.push(message), idle)
  const removeChips = () => {
    e.books[0].expire(Infinity)
    for (const [name, account] of e.ledger.accounts) {
      assert.ok(e.ledger.consume(name, [account.stock[0], 0, 0]))
    }
  }
  assert.ok(e.ledger.grant('player', 0, [99, 0, 0]))
  removeChips()
  for (let t = 1; t <= 9; t++) tick(e, t)
  assert.equal(e.ledger.publicStock[0], 1)
  assert.equal(e.macro(9).liquidity, 'thin')
  tick(e, 10)
  assert.equal(e.ledger.publicStock[0], 0)
  assert.ok(events.some((line) => line.kind === 'support'))
  removeChips()
  for (let t = 11; t <= 35; t++) tick(e, t)
  assert.equal(e.macro(35).liquidity, 'exhausted')
  assert.equal(events.filter((line) => line.kind === 'drought').length, 1)
  assert.equal(e.comparison().history.at(-1)!.tick, 32)
})

test('inventory surplus lowers both maker quotes and stale agent ladders expire', () => {
  const base = new Economy(42, idle, idle)
  const loaded = new Economy(42, idle, idle)
  assert.ok(loaded.ledger.grant('maker-11', 0, [100, 0, 0]))
  tick(base, 1)
  tick(loaded, 1)
  assert.ok(loaded.books.every((b) => b.orders().every((o) => o.tick === 1)))
  for (const side of ['buy', 'sell'] as const) {
    const tail = (e: Economy) =>
      e.books[0]
        .orders('maker-11')
        .filter((o) => o.side === side)
        .at(-1)!.price
    assert.ok(tail(loaded) < tail(base))
  }
})

test('bounded shocks, temporary expiry, fixed CPI and full periodic tax rebate', () => {
  const e = new Economy(5, idle, idle)
  const initial = e.macro(0).money
  for (const s of ['mint', 'tax', 'drop', 'panic'] as const) {
    for (let n = 0; n < 8; n++) e.shock(s, 0)
    assert.equal(e.macro(0).shocks[s], 3)
  }
  const issued = 3 * Math.floor(initial / 10)
  for (let t = 1; t <= 200; t++) {
    tick(e, t)
    const m = e.macro(t)
    assert.equal(m.money, initial + issued)
    assert.equal(m.minted, issued)
    assert.equal(m.taxBps, t < 200 ? 800 : 100)
    if (t % 50 === 0) {
      assert.ok(m.taxes > 0)
      assert.equal(e.ledger.taxPool, 0)
    }
    if (t < 100) assert.equal(m.inflation, null)
    if (t === 100)
      assert.equal(m.inflation, basketPrice(e.books.map((b) => b.price)) / basketPrice(reference) - 1)
  }
  assert.deepEqual(e.macro(200).shocks, { mint: 3, tax: 0, drop: 0, panic: 0 })
})

test('Gini and insolvency include frozen assets, undefined denominators are null', () => {
  const l = new Ledger(200)
  const metrics = () => distribution(l, [...reference])
  assert.equal(metrics().bankruptcy, null)
  l.add('empty', 0, [0, 0, 0])
  assert.equal(metrics().gini, null)
  l.add('holder', 0, [1, 0, 0])
  new OrderBook(0, l, reference[0]).place(
    'holder',
    {
      asset: 0,
      kind: 'limit',
      price: reference[0],
      side: 'sell',
      qty: 1,
    },
    100,
    0,
  )
  assert.equal(metrics().gini, 0.5)
  assert.equal(metrics().bankruptcy, 0.5)
  assert.equal(metrics().ranking[0].nav, reference[0])
})
