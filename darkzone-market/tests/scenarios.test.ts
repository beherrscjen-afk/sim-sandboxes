import assert from 'node:assert/strict'
import test from 'node:test'
import { MarketSession } from '../src/engine/session.js'
import { catalog } from '../src/game/catalog.js'
import { CHALLENGE_TICKS, DEFAULT_TICK_INTERVAL_MS, NPC_COUNT, SUPPLY_INTERVAL } from '../src/game/rules.js'
import type { ActionV1 } from '../src/protocol/v1.js'

function sender(session: MarketSession) {
  let nextId = 0
  return (action: ActionV1, actor: 'player' | 'ai' = 'player') => {
    const command = { schemaVersion: 1, runId: session.runId, commandId: ++nextId, ...action }
    return actor === 'player' ? session.dispatch(command) : session.dispatchAI(command)
  }
}

test('barter applies the fee and compression atomically, restores quota on refresh and rejects stale quotes', () => {
  const session = new MarketSession()
  const send = sender(session)
  const offer = session.snapshot().contacts[0]
  assert.equal(offer.id, 'barter_ap_ammo')
  const before = session.snapshot()
  const redeem = () => send({ type: 'BARTER', payload: { offerId: offer.id, offerRevision: offer.revision } })
  assert.ok(redeem().ok)
  const exchanged = session.snapshot()
  assert.equal(exchanged.player.cash, before.player.cash - offer.cashFee)
  assert.equal(exchanged.economy.taxPool, before.economy.taxPool + offer.cashFee)
  assert.equal(exchanged.economy.money, before.economy.money)
  assert.equal(exchanged.player.warehouse.totalQuotaUsed, before.player.warehouse.totalQuotaUsed - 3)
  assert.ok(redeem().ok)
  assert.ok(redeem().ok)
  const full = session.snapshot()
  assert.equal(redeem().reason, 'barterLimit')
  assert.deepEqual(session.snapshot().economy, full.economy)
  assert.deepEqual(session.snapshot().player.warehouse, full.player.warehouse)
  session.advance(offer.nextTick - 1)
  assert.equal(session.snapshot().contacts[0].remaining.player, 0)
  session.advance(1)
  assert.equal(session.snapshot().contacts[0].remaining.player, 3)
  assert.equal(redeem().reason, 'staleOffer')
  session.audit()
})
