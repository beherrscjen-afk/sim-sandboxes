import { test } from 'node:test'
import assert from 'node:assert/strict'
import { MarketSession, commodityIds, type ActionV1 } from '../src/index.js'
import { Ledger } from '../src/engine/ledger.js'
import { OrderBook } from '../src/engine/orderBook.js'
import { priceBands } from '../src/engine/depthBands.js'

test('whole book aggregation keeps side and owner counts, a sparse reference band and inclusive boundaries', () => {
  const ledger = new Ledger()
  ledger.add('owner', 10_000, [60, 0, 0])
  ledger.add('counterparty', 10_000, [60, 0, 0])
  const book = new OrderBook(0, ledger, 500)
  book.place('owner', { asset: 0, side: 'buy', kind: 'limit', price: 1, qty: 2 }, 100, 0)
  for (const price of [310, 410, 460, 560, 650, 699, 700])
    book.place(price === 699 ? 'owner' : 'counterparty', { asset: 0, side: 'sell', kind: 'limit', price, qty: 3 }, 100, 0)
  assert.equal(book.depth('sell').length, 5)
  const bands = priceBands(book, 50, 500, 'owner')
  assert.equal(bands.reduce((sum, band) => sum + band.totalQty, 0), 23)
  assert.deepEqual(bands.find(b => b.fromPrice === 650), {
    fromPrice: 650, toPrice: 699, totalQty: 6, playerQty: 3, bidQty: 0, askQty: 6, containsOfficialPrice: false,
  })
  assert.deepEqual(bands.find(b => b.containsOfficialPrice), {
    fromPrice: 500, toPrice: 549, totalQty: 0, playerQty: 0, bidQty: 0, askQty: 0, containsOfficialPrice: true,
  })
  assert.equal(bands[0].fromPrice, 1)
  assert(Object.isFrozen(bands) && bands.every(Object.isFrozen))
  ledger.audit(book.audit())
})

test('snapshot tracks only outstanding player orders across all goods, partial fill and cancellation', () => {
  const run = new MarketSession({ ai: true })
  for (const [i, assetId] of commodityIds.entries()) {
    const m = run.snapshot().markets[assetId]
    assert.equal(m.depthBandWidth, [50,100,100,200,200,500,1000][i])
    assert.equal(m.depthBands.filter(x => x.containsOfficialPrice).length, 1)
    assert(m.depthBands.some(x => x.containsOfficialPrice && x.fromPrice <= m.officialPrice && m.officialPrice <= x.toPrice))
  }
  let id = 0
  const send = (action: ActionV1) => run.dispatch({ schemaVersion: 1, runId: run.runId, commandId: ++id, ...action })
  const before = run.snapshot()
  const sale = send({ type: 'LIST_ITEMS', payload: { assetId: 'field_medkit', qty: 2, price: 499 } })
  assert(sale.order?.id)
  const bands = run.snapshot().markets.field_medkit.depthBands
  assert.equal(bands.find(b => b.fromPrice === 450)?.playerQty, 2)
  assert.equal(before.markets.field_medkit.depthBands.some(b => b.playerQty), false)
  assert.equal(run.snapshot().markets.weapon_parts.depthBands, before.markets.weapon_parts.depthBands)
  const buy = run.dispatchAI({ schemaVersion: 1, runId: run.runId, commandId: 1,
    type: 'BUY_NOW', payload: { assetId: 'field_medkit', qty: 1, priceLimit: 499 } })
  assert.equal(buy.order?.filled, 1)
  assert.equal(run.snapshot().markets.field_medkit.depthBands.find(b => b.fromPrice === 450)?.playerQty, 1)
  assert(send({ type: 'CANCEL_LISTING', payload: { assetId: 'field_medkit', orderId: sale.order.id } }).ok)
  assert.equal(run.snapshot().markets.field_medkit.depthBands.some(b => b.playerQty), false)
  run.audit()
})
