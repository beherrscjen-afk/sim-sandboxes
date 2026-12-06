import assert from 'node:assert/strict'
import { test } from 'node:test'
import { MarketSession, type ActionV1 } from '../src/index.js'

function commands(run: MarketSession, role: 'player' | 'ai' = 'player') {
  let commandId = 0
  return (action: ActionV1) => {
    const command = { ...action, schemaVersion: 1, runId: run.runId, commandId: ++commandId }
    if (role === 'ai') return run.dispatchAI(command)
    return run.dispatch(command)
  }
}

test('an old player listing settles at its own tax while the current buyer pays the new tax', () => {
  const session = new MarketSession({ ai: true })
  const player = commands(session)
  const ai = commands(session, 'ai')
  const start = session.snapshot()
  const item = start.player.warehouse.items.find(({ assetId }) => assetId === 'field_medkit')!
  const listing = player({
    type: 'LIST_ITEMS',
    payload: { assetId: 'field_medkit', price: 499, qty: 1, instanceIds: [item.instanceId] },
  })
  assert.equal(listing.order?.reason, 'rested')
  assert.equal(listing.listingFee, 3)
  assert.equal(session.snapshot().player.warehouse.items.find(i => i.instanceId === item.instanceId)?.zone, 'listed')
  assert.equal(session.snapshot().player.warehouse.totalQuotaUsed, start.player.warehouse.totalQuotaUsed)

  assert.equal(player({ type: 'SET_TAX', payload: { bps: 300 } }).ok, true)
  assert.equal(session.snapshot().player.orders[0].taxBps, 100)
  assert.equal(ai({ type: 'BUY_NOW', payload: { assetId: 'field_medkit', qty: 1, priceLimit: 499 } }).order?.filled, 1)
  const end = session.snapshot()
  assert.equal(end.tick, 0)
  assert.equal(end.player.cash - start.player.cash, 494 - listing.listingFee!)
  assert.equal(start.ai!.cash - end.ai!.cash, 514)
  assert.equal(end.economy.taxes - start.economy.taxes, 20)
  assert.equal(end.player.warehouse.totalQuotaUsed, start.player.warehouse.totalQuotaUsed - 1)
  assert.equal(end.player.warehouse.items.some(i => i.instanceId === item.instanceId), false)
  assert.equal(end.markets.field_medkit.naturalVolume, 1)
  assert.equal(end.markets.field_medkit.systemVolume, 0)
  session.audit()
})

test('an immediate sale respects its minimum price and a cancelled listing restores the reserved instance', () => {
  const session = new MarketSession()
  const player = commands(session)
  const start = session.snapshot()
  const bestBid = start.markets.field_medkit.bids[0].price
  const result = player({ type: 'SELL_NOW', payload: { assetId: 'field_medkit', qty: 2, priceLimit: bestBid } })
  assert.equal(result.ok, true)
  assert.equal(result.reason, 'priceLimit')
  assert.equal(result.order?.filled, 1)
  assert.equal(result.order?.remaining, 1)
  assert.equal(session.snapshot().player.stock.field_medkit, start.player.stock.field_medkit - 1)

  const requested = session.snapshot().player.warehouse.items.find(({ assetId }) => assetId === 'field_medkit')!
  const listing = player({
    type: 'LIST_ITEMS',
    payload: { assetId: 'field_medkit', qty: 1, price: 2000, instanceIds: [requested.instanceId] },
  })
  assert(listing.order?.id)
  assert.equal(player({
    type: 'CANCEL_LISTING',
    payload: { assetId: 'field_medkit', orderId: listing.order.id },
  }).order?.reason, 'cancelled')
  assert.equal(session.snapshot().player.warehouse.items.find(i => i.instanceId === requested.instanceId)?.zone, 'warehouse')
  assert.equal(session.snapshot().player.orders.length, 0)
  session.audit()
})

test('model commands cannot spoof human event, tax or contact authority', () => {
  const session = new MarketSession({ ai: true })
  const player = commands(session)
  const ai = commands(session, 'ai')
  const before = session.snapshot()
  const forbidden: ActionV1[] = [
    { type: 'TRIGGER_EVENT', payload: { event: 'SHORTAGE', assetId: 'thermal_optic' } },
    { type: 'SET_TAX', payload: { bps: 800 } },
    { type: 'REFRESH_CONTACT', payload: { offerId: 'special_offer' } },
    { type: 'AUTO_ORGANIZE_WAREHOUSE', payload: {} },
  ]
  for (const action of forbidden) assert.equal(ai(action).reason, 'forbidden')
  assert.equal(session.snapshot(), before)
  assert.equal(player({ type: 'REFRESH_CONTACT', payload: { offerId: 'special_offer' } }).reason, 'forbidden')
  assert.equal(session.snapshot(), before)
  assert.equal(player({ type: 'TRIGGER_EVENT', payload: { event: 'SHORTAGE', assetId: 'thermal_optic' } }).ok, true)
  assert.equal(session.snapshot().manualEventsTriggered, true)
  assert.equal(session.exportReplay().manualEventsTriggered, true)
  assert.equal(session.snapshot().activeEvents[0].assetId, 'thermal_optic')
  session.audit()
})

test('a stale barter and duplicate listing IDs have no inventory side effects', () => {
  const session = new MarketSession({ mode: 'sandbox' })
  const player = commands(session)
  const first = session.snapshot()
  const offer = first.contacts.find(({ id }) => id === 'special_offer')!
  const id = first.player.warehouse.items[0]
  assert.equal(player({ type: 'REFRESH_CONTACT', payload: { offerId: 'special_offer' } }).ok, true)
  const before = session.snapshot()
  assert.equal(player({ type: 'BARTER', payload: { offerId: offer.id, offerRevision: offer.revision } }).reason, 'staleOffer')
  assert.equal(player({
    type: 'LIST_ITEMS',
    payload: { assetId: id.assetId, qty: 2, price: 2000, instanceIds: [id.instanceId, id.instanceId] },
  }).reason, 'invalidCommand')
  assert.deepEqual(session.snapshot().player, before.player)
  assert.deepEqual(session.snapshot().contacts, before.contacts)
  session.audit()
})
