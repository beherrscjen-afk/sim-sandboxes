import assert from 'node:assert/strict'
import test from 'node:test'
import { MarketSession, applyReplaySegment, commodityIds, type ActionV1 } from '../src/index.js'

export const stressSeeds = [0, 1, 2, 3, 4, 42, 64, 2026, 98765, 4294967295]
const weather: Extract<ActionV1, { type: 'TRIGGER_EVENT' }>['payload'][] = [
  { event: 'CAPITAL_LEVY' },
  { event: 'ATTRITION_SURGE' },
  { event: 'STATE_DUMP', assetId: 'field_medkit' },
  { event: 'TEMP_TAX' },
  { event: 'SHORTAGE', assetId: 'weapon_parts' },
]

for (const mode of ['ordinary', 'frequent-disasters'] as const) {
  for (const seed of stressSeeds) test(mode + ': 10,000 individually audited sandbox ticks, seed ' + seed, () => {
    const start = performance.now()
    const run = new MarketSession({ mode: 'sandbox', seed, ai: true })
    const send = (action: ActionV1) =>
      run.dispatch({ schemaVersion: 1, runId: run.runId, commandId: ++commandId, ...action })
    let commandId = 0
    send({ type: 'SET_SPEED', payload: { speed: 5 } })
    const opening = run.snapshot()
    const initial = opening.economy.money
    const frameTimes: number[] = []
    const scheduledFrames: number[] = []
    const interventionFrames: number[] = []
    const accepted = new Map<string, number>()
    let framesMaxMs = 0
    let snapshotBytes = 0
    let activeCashMin = opening.economy.participantCash
    let reviewedSegments = 0
    let prevPrepCompleted = 0
    let prevRebates = 0
    let minimumRecoveryPoint = 0
    let cashAfterRecovery = 0
    const continuation = seed === 42 ? new MarketSession(run.options) : null

    for (let tick = 1; tick <= 10_000; tick++) {
      const frameStart = performance.now()
      let intervened = false
      if (mode === 'frequent-disasters' && tick % 48 === 1) {
        const payload = weather[Math.floor(tick / 48) % weather.length]
        const result = send({ type: 'TRIGGER_EVENT', payload })
        if (result.ok) {
          accepted.set(payload.event, (accepted.get(payload.event) ?? 0) + 1)
          intervened = true
        }
      }
      const assetId = commodityIds[tick % commodityIds.length]
      if (tick % 53 === 0) send({ type: 'BUY_NOW', payload: { assetId, qty: 2 } })
      if (tick % 59 === 0) send({ type: 'SELL_NOW', payload: { assetId, qty: 3 } })
      if (tick % 383 === 0) send({ type: 'AUTO_ORGANIZE_WAREHOUSE', payload: {} })

      run.advance(1)
      const view = run.snapshot()
      const frameMs = performance.now() - frameStart
      frameTimes.push(frameMs)
      if (view.stats.prepCompleted > prevPrepCompleted) scheduledFrames.push(frameMs)
      if (intervened) interventionFrames.push(frameMs)
      prevPrepCompleted = view.stats.prepCompleted
      framesMaxMs = Math.max(frameMs, framesMaxMs)

      run.audit()
      assert.equal(view.economy.money, initial)
      assert(view.economy.participantCash >= 0)
      assert(view.economy.publicAvailable >= 0 && view.economy.publicFrozen >= 0 && view.economy.publicSealed >= 0)
      assert.equal(view.economy.publicCash,
        view.economy.publicAvailable + view.economy.publicFrozen + view.economy.publicSealed + view.economy.taxPool)
      activeCashMin = Math.min(activeCashMin, view.economy.participantCash)
      if (!minimumRecoveryPoint && view.economy.participantCash * 100 < opening.economy.participantCash * 45)
        minimumRecoveryPoint = view.economy.participantCash
      if (minimumRecoveryPoint && view.stats.recycled > prevRebates)
        cashAfterRecovery = Math.max(cashAfterRecovery, view.economy.participantCash)
      prevRebates = view.stats.recycled
      assert.equal(view.leaderboard.total, 242)
      assert(view.player.used <= view.player.capacity)
      assert(view.player.cash >= 0 && view.player.locked >= 0)
      for (const id of commodityIds) assert(view.player.sellable[id] >= 0 && view.player.sellable[id] <= view.player.stock[id])
      for (const { id, referencePrice } of view.catalog) {
        const book = view.markets[id]
        assert(book.bids.length <= 5 && book.asks.length <= 5)
        assert(book.officialPrice >= Math.ceil(referencePrice * .5) && book.officialPrice <= Math.floor(referencePrice * 2.5))
        assert(book.minListingPrice >= Math.ceil(referencePrice * .25) && book.maxListingPrice <= referencePrice * 10)
        if (book.bids.length && book.asks.length) assert(book.bids[0].price < book.asks[0].price)
      }

      if (tick % 250 === 0) {
        const closed = run.takeReplaySegments()
        reviewedSegments += closed.length
        if (continuation) {
          for (const segment of closed) applyReplaySegment(continuation, segment)
          continuation.takeReplaySegments()
          assert.deepEqual(continuation.checkpoint(), run.checkpoint())
        }
        snapshotBytes = Math.max(snapshotBytes, Buffer.byteLength(JSON.stringify(view)))
      }
    }
    assert.equal(reviewedSegments, 40)
    assert(snapshotBytes < 100_000)
    const view = run.snapshot()
    assert.equal(view.tick, 10_000)
    assert(view.stats.prepCompleted > 0 && view.stats.prepValue > 0)
    assert(view.economy.participantCash > 0 && activeCashMin > 0)
    if (mode === 'ordinary') assert.equal(view.manualEventsTriggered, false)
    else {
      assert.equal(view.manualEventsTriggered, true)
      for (const event of ['CAPITAL_LEVY', 'ATTRITION_SURGE', 'TEMP_TAX', 'SHORTAGE']) {
        assert((accepted.get(event) ?? 0) > 0, event + ' never triggered in the legal stress schedule')
      }
    }
    const summarizeFrames = (samples: number[]) => {
      const sorted = samples.sort((a, b) => a - b)
      const percentile = (p: number) => +(sorted[Math.ceil(p * sorted.length) - 1] ?? 0).toFixed(3)
      return { count: sorted.length, p95: percentile(.95), p99: percentile(.99) }
    }
    const measured = summarizeFrames(frameTimes)
    console.log(JSON.stringify({
      mode, seed, ticks: view.tick, participants: view.leaderboard.total, snapshotBytes, reviewedSegments,
      seconds: +((performance.now() - start) / 1000).toFixed(2),
      speed: view.speed, frameMs: { ...measured, max: +framesMaxMs.toFixed(3) },
      scheduledFramesMs: summarizeFrames(scheduledFrames), interventionFramesMs: summarizeFrames(interventionFrames),
      cash: { minimum: activeCashMin, initial: opening.economy.participantCash, end: view.economy.participantCash },
      emergencyShare: view.stats.emergencyValue / view.stats.prepValue, recycled: view.stats.recycled,
      thresholdCrossing: minimumRecoveryPoint, cashAfterRecovery,
      triggered: Object.fromEntries(accepted),
    }))
    assert(measured.p95 <= 50, '5x p95 exceeded 50 ms')
    assert(measured.p99 <= 100, '5x p99 exceeded 100 ms')
  })
}
