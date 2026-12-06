import test from 'node:test'
import assert from 'node:assert/strict'
import { Ledger, MAX_ORDERS, PRICE_CAP, QTY_CAP } from '../src/engine/ledger.js'
import { OrderBook } from '../src/engine/orderBook.js'
import type { Side } from '../src/engine/types.js'

function fixture(cash = 1000) {
  const ledger = new Ledger(10, [0, 1, 0])
  ledger.add('player', cash, [5, 0, 0])
  ledger.add('a', 1000, [5, 5, 0])
  ledger.add('b', 1000, [5, 5, 0])
  const book = new OrderBook(0, ledger, 100)
  const player = ledger.account('player')
  const order = (owner: string, side: Side, qty: number, price?: number, bps = 0) => {
    const receipt = book.place(
      owner,
      { asset: 0, kind: price === undefined ? 'market' : 'limit', side, qty, price },
      bps,
      0,
    )
    ledger.audit()
    return receipt
  }
  return { ledger, book, order, player }
}

test('best price first, then FIFO, with partial fills at each maker price', () => {
  const { ledger, book, order, player } = fixture()
  order('a', 'sell', 2, 110)
  const a = order('a', 'sell', 2, 100)
  const b = order('b', 'sell', 3, 100)
  assert.ok(a.id! < b.id!)
  assert.deepEqual(book.depth('sell', 1), [{ price: 100, qty: 5 }])
  order('player', 'buy', 3, 120)
  assert.equal(player.cash, 700)
  assert.equal(player.locked, 0)
  assert.equal(book.orders('b')[0].qty, 2)
  assert.equal(ledger.account('a').cash, 1200)
  order('player', 'buy', 3)
  assert.deepEqual(
    book.trades.map((t) => [t.price, t.qty]),
    [
      [100, 2],
      [100, 1],
      [100, 2],
      [110, 1],
    ],
  )
  assert.equal(book.price, 110)
  assert.equal(ledger.traded[0], 6)
})

test('market sell sweeps descending bids until free inventory runs out', () => {
  const { book, order, player } = fixture()
  order('a', 'buy', 4, 90)
  order('b', 'buy', 3, 101)
  const r = order('player', 'sell', 9)
  assert.equal(r.filled, 5)
  assert.equal(r.remaining, 4)
  assert.match(r.reason, /stockShort/)
  assert.equal(player.cash, 1483)
  assert.equal(book.orders('player').length, 0)
})

test('self-cross cancels the taker remainder and leaves the resting order intact', () => {
  const { book, order, player } = fixture()
  order('player', 'sell', 2, 100)
  assert.equal(order('player', 'buy', 1).ok, false)
  order('a', 'sell', 1, 90)
  const r = order('player', 'buy', 3, 110)
  assert.equal(r.filled, 1)
  assert.equal(r.remaining, 2)
  assert.match(r.reason, /selfTrade/)
  assert.equal(player.locked, 0)
  assert.equal(player.held[0], 2)
  assert.equal(book.best('buy'), null)
})

test('cancellation after partial fill releases only unused cash or stock', () => {
  const { ledger, book, player, order } = fixture()
  order('a', 'sell', 1, 90)
  const bid = order('player', 'buy', 3, 100, 100)
  assert.equal(player.locked, 202)
  assert.equal(player.cash, 707)
  assert.equal(book.cancel('a', bid.id!).ok, false)
  assert.equal(book.cancel('player', bid.id!).remaining, 2)
  assert.equal(book.cancel('player', bid.id!).ok, false)
  assert.equal(player.cash, 909)
  const ask = order('player', 'sell', 3, 120)
  order('a', 'buy', 2)
  assert.equal(book.cancel('player', ask.id!).remaining, 1)
  assert.equal(player.held[0], 0)
  assert.equal(player.stock[0], 4)
  ledger.audit()
})

test('empty markets and unaffordable remainders never rest', () => {
  const { book, player, order } = fixture(202)
  const empty = order('player', 'buy', 2)
  assert.deepEqual([empty.ok, empty.filled, empty.remaining], [false, 0, 2])
  assert.match(empty.reason, /emptyBook/)
  assert.equal(book.price, 100)
  order('a', 'sell', 4, 100)
  const r = order('player', 'buy', 3, undefined, 100)
  assert.deepEqual([r.filled, r.remaining, player.cash, player.locked], [2, 1, 0, 0])
  assert.match(r.reason, /cashShort/)
  assert.equal(book.orders('player').length, 0)
})

test('old bids and asks retain individual tax rates after shocks', () => {
  const { ledger, player, order } = fixture(206)
  order('player', 'buy', 2, 101, 100)
  assert.equal(player.cash, 0)
  order('a', 'sell', 1, undefined, 200)
  order('b', 'sell', 1, undefined, 200)
  assert.equal(player.locked, 0)
  assert.equal(ledger.taxes, 10)
  order('player', 'sell', 1, 101, 100)
  order('a', 'buy', 1, undefined, 200)
  assert.equal(player.cash, 99)
  assert.equal(ledger.taxPool, 15)
  assert.equal(ledger.reserve, 10)
  assert.ok(ledger.rebate('a', 15))
  assert.equal(ledger.taxes, 15)
  ledger.audit()
})

test('shared funding, order cap, expiry and marked wealth across separate books', () => {
  const { ledger, book, order } = fixture()
  const second = new OrderBook(1, ledger, 12)
  const bid = { kind: 'limit', side: 'buy', asset: 1, price: 1, qty: 1 } as const
  order('player', 'buy', 10, 100)
  order('player', 'sell', 3, 120)
  assert.equal(ledger.value('player', [100, 12, 1]), 1500)
  assert.match(second.place('player', bid, 0, 0).reason, /cashShort/)
  for (let i = 0; i < MAX_ORDERS; i++) assert.ok(order('a', 'buy', 1, 1).ok)
  assert.match(second.place('a', bid, 0, 0).reason, /orderCap/)
  book.expire(1)
  assert.equal(book.orders().length, 2)
  assert.ok(second.place('a', bid, 0, 0).ok)
  ledger.audit()
})

test('invalid numbers cannot enter orders, receipts or supply counters', () => {
  const { ledger, book, order } = fixture()
  for (const n of [0, -1, 0.1, NaN, Infinity, 2 ** 53, QTY_CAP + 1]) {
    const r = order('a', 'buy', n, 1)
    assert.equal(r.ok, false)
    assert.ok(Number.isSafeInteger(r.remaining))
    assert.equal(order('a', 'buy', 1, n).ok, false)
  }
  assert.equal(order('a', 'buy', 1, PRICE_CAP + 1).ok, false)
  assert.equal(order('a', 'buy', 1, 1, 10000).ok, false)
  assert.equal(book.orders().length, 0)
  assert.equal(ledger.mint('a', 1e15), false)
  assert.equal(ledger.grant('a', 10, [0, 2, 0]), false)
  assert.equal(ledger.consume('a', [2, 6, 0]), false)
  assert.equal(ledger.produce('a', [2, NaN, 0]), false)
  assert.equal(ledger.produce('a', [1e9, 0, 0]), false)
  assert.ok(ledger.grant('a', 10, [0, 1, 0]))
  assert.ok(ledger.consume('a', [2, 6, 0]))
  ledger.audit()
})

test('MAX uses available cash and inventory after reservations and rounds tax per unit', () => {
  const { book, order, player } = fixture(305)
  order('player', 'buy', 1, 100, 100)
  order('player', 'sell', 2, 200)
  const bid = { asset: 0, side: 'buy', kind: 'limit', price: 101 } as const
  const ask = { asset: 0, side: 'sell', kind: 'limit', price: 101 } as const
  assert.equal(book.maxOrderQty('player', bid, 100), 1)
  assert.equal(book.maxOrderQty('player', bid, 0), 2)
  assert.equal(book.maxOrderQty('player', { ...bid, price: NaN }, 100), 0)
  assert.equal(book.maxOrderQty('player', ask, 100), 3)
  assert.equal(player.cash, 204)
  assert.equal(player.held[0], 2)
})

test('market buy MAX matches affordable full-depth sweep and stops before self-trade', () => {
  const { book, order, player } = fixture(850)
  for (let i = 100; i <= 104; i++) order('a', 'sell', 1, i)
  order('b', 'sell', 1, 105)
  order('player', 'sell', 1, 105)
  order('b', 'sell', 1, 105)
  const buy = { asset: 0, side: 'buy', kind: 'market' } as const
  const qty = book.maxOrderQty('player', buy, 100)
  assert.equal(qty, 6)
  assert.equal(book.place('player', { ...buy, qty }, 100, 0).filled, qty)
  assert.equal(player.cash, 224)
  assert.equal(book.maxOrderQty('player', buy, 100), 0)
})

test('market sell MAX uses fillable liquidity and stops at a higher-priority own bid', () => {
  const { ledger, order, book, player } = fixture()
  const sell = { asset: 0, side: 'sell', kind: 'market' } as const
  assert.equal(book.maxOrderQty('player', sell, 800), 0)
  order('a', 'buy', 2, 103, 50)
  order('player', 'buy', 1, 102, 100)
  order('b', 'buy', 4, 100, 200)
  const qty = book.maxOrderQty('player', sell, 800)
  assert.equal(qty, 2)
  assert.equal(book.place('player', { ...sell, qty }, 800, 0).filled, qty)
  assert.equal(player.stock[0], 3)
  assert.equal(book.best('buy'), 102)
  assert.equal(book.maxOrderQty('player', sell, 800), 0)
  ledger.audit(book.audit())
})

test('maximum price and quantity settle exactly at the maximum safe tax rate', () => {
  const l = new Ledger()
  const buyTax = 9999
  const sellTax = 9998
  const buyFee = 999_900
  const sellFee = 999_800
  const funding = (PRICE_CAP + buyFee) * QTY_CAP
  l.add('buyer', funding, [0, 0, 0])
  l.add('seller', 0, [QTY_CAP, 0, 0])
  const b = new OrderBook(0, l, PRICE_CAP)
  const sell = { asset: 0, side: 'sell', kind: 'limit', price: PRICE_CAP, qty: QTY_CAP } as const
  const buy = { asset: 0, side: 'buy', kind: 'market' } as const
  assert.equal(b.place('seller', sell, sellTax, 0).remaining, QTY_CAP)
  const qty = b.maxOrderQty('buyer', buy, buyTax)
  assert.equal(qty, QTY_CAP)
  assert.equal(b.place('buyer', { ...buy, qty }, buyTax, 0).filled, QTY_CAP)
  assert.equal(l.account('buyer').cash, 0)
  assert.equal(l.account('seller').cash, (PRICE_CAP - sellFee) * QTY_CAP)
  assert.equal(l.taxPool, (buyFee + sellFee) * QTY_CAP)
  assert.equal(l.money, funding)
  l.audit(b.audit())
})

test('MAX and matching share the remaining lifetime counter capacity', () => {
  const { ledger, book, order } = fixture()
  const buy = { asset: 0, side: 'buy', kind: 'market' } as const
  order('a', 'sell', 4, 100, 100)
  ledger.taxes = Number.MAX_SAFE_INTEGER - 5 // synthetic cumulative counter after old rebates
  assert.equal(book.maxOrderQty('player', buy, 100), 2)
  const r = book.place('player', { ...buy, qty: 4 }, 100, 0)
  assert.deepEqual([r.filled, r.remaining, r.reason, r.cancelledRemainder], [2, 2, 'volumeCap', true])
  assert.equal(book.best('sell'), 100)
  assert.equal(ledger.taxes, Number.MAX_SAFE_INTEGER - 1)
  ledger.audit(book.audit())
})

test('cross-book audit detects omitted, duplicated and altered resting reservations', () => {
  const { ledger, book, order } = fixture()
  order('player', 'buy', 1, 90)
  const [resting] = book.audit()
  assert.throws(() => ledger.audit([]), /Reservation/)
  assert.throws(() => ledger.audit([resting, resting]), /Duplicate/)
  assert.throws(() => ledger.audit([{ ...resting, qty: 2 }]), /Reservation/)
  ledger.audit([resting])
})
