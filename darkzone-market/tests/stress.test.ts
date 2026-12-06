import assert from 'node:assert/strict'
import test from 'node:test'
import { MarketSession, applyReplaySegment, commodityIds, type ActionV1 } from '../src/index.js'

const seeds = [0, 1, 2, 3, 4, 42, 64, 2026, 98765, 4294967295]

for (const seed of seeds) test('10,000 audited sandbox ticks, seed ' + seed, () => {
  const start = performance.now()
  const sim = new MarketSession({ mode: 'sandbox', seed, ai: true })
  let commandId = 0
  const send = (action: ActionV1) => sim.dispatch({ schemaVersion: 1, runId: sim.runId, commandId: ++commandId, ...action })
  const initial = sim.snapshot().economy.money
  let maxSnapshotBytes = 0
  let segments = 0
  const replayed = seed === 42 ? new MarketSession(sim.options) : null
  for (let t = 1; t <= 10_000; t++) {
    if (t % 173 === 0) send({ type: 'TRIGGER_EVENT', payload: { event: 'SHORTAGE', assetId: commodityIds[t % 7] } })
    if (t % 251 === 0) send({ type: 'TRIGGER_EVENT', payload: { event: 'RUSH_BUYOUT', assetId: commodityIds[t % 7] } })
    if (t % 211 === 0) send({ type: 'TRIGGER_EVENT', payload: { event: 'SUPPLY_SURGE', assetId: commodityIds[t % 7] } })
    if (t % 199 === 0) send({ type: 'TRIGGER_EVENT', payload: { event: 'TEMP_TAX' } })
    if (t % 53 === 0) send({ type: 'BUY_NOW', payload: { assetId: commodityIds[t % 7], qty: 2 } })
    if (t % 59 === 0) send({ type: 'SELL_NOW', payload: { assetId: commodityIds[t % 7], qty: 3 } })
    if (t % 383 === 0) send({ type: 'AUTO_ORGANIZE_WAREHOUSE', payload: {} })
    sim.advance(1)
    sim.audit()
    if (t % 250 === 0) {
      const closed = sim.takeReplaySegments()
      segments += closed.length
      if (replayed) {
        for (const segment of closed) applyReplaySegment(replayed, segment)
        replayed.takeReplaySegments()
        assert.deepEqual(replayed.checkpoint(), sim.checkpoint())
      }
      const view = sim.snapshot()
      assert.equal(view.economy.money, initial)
      assert.equal(view.leaderboard.total, 242)
      assert(view.player.used <= view.player.capacity)
      assert(view.player.cash >= 0 && view.player.locked >= 0)
      for (const book of Object.values(view.markets)) {
        assert(book.bids.length <= 5 && book.asks.length <= 5)
        if (book.bids.length && book.asks.length) assert(book.bids[0].price < book.asks[0].price)
      }
      maxSnapshotBytes = Math.max(maxSnapshotBytes, JSON.stringify(view).length)
    }
  }
  assert.equal(segments, 40)
  assert(maxSnapshotBytes < 100_000)
  const view = sim.snapshot()
  const sums = Object.values(view.markets).reduce((total, book) => total + book.naturalVolume, 0)
  console.log(JSON.stringify({ seed, ticks: view.tick, participants: view.leaderboard.total,
    naturalVolume: sums, maxSnapshotBytes, segments, seconds: +( (performance.now() - start) / 1000).toFixed(2) }))
})
