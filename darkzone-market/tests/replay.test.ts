import assert from 'node:assert/strict'
import test from 'node:test'
import { MarketClock, MarketSession, applyReplaySegment, replay, replayJSON, type ActionV1 } from '../src/index.js'

function player(run: MarketSession) {
  let commandId = 0
  return (action: ActionV1) => run.dispatch({ schemaVersion: 1, runId: run.runId, commandId: ++commandId, ...action })
}

test('challenge replays same-tick commands, manual intervention, and the final result', () => {
  const sim = new MarketSession({ seed: 64, ai: true })
  const send = player(sim)
  send({ type: 'SET_SPEED', payload: { speed: 5 } })
  send({ type: 'STEP', payload: {} })
  send({ type: 'BUY_NOW', payload: { assetId: 'field_medkit', qty: 2, priceLimit: 800 } })
  send({ type: 'BARTER', payload: { offerId: 'barter_ap_ammo' } })
  sim.advance(245)
  send({ type: 'TRIGGER_EVENT', payload: { event: 'SHORTAGE', assetId: 'circuit_board' } })
  sim.dispatchAI({ schemaVersion: 1, runId: sim.runId, commandId: 1, type: 'SET_SUPPLY_STRATEGY', payload: { strategy: 'bulk_scavenger' } })
  sim.advance(1000)
  const data = sim.exportReplay()
  const copy = replayJSON(JSON.stringify(data))
  assert.notEqual(copy.runId, sim.runId)
  assert.deepEqual(copy.exportReplay(), data)
  assert.deepEqual(copy.snapshot().player, sim.snapshot().player)
  assert.equal(data.final.tick, 360)
  assert.equal(data.manualEventsTriggered, true)
  assert.equal(data.result?.rank, sim.snapshot().leaderboard.player.rank)
  assert.throws(() => replay({ ...data, rulesVersion: 'three-asset-v1' }), /header/)
  assert.throws(() => replay({ ...data, segments: data.segments.slice(1) }), /missing a segment/)
  assert.throws(() => replay({ ...data, result: { ...data.result, rank: 0 } }), /final replay/)
  const [first, ...others] = data.segments
  assert.throws(() => replay({ ...data, segments: [{ ...first, inputs: [first.inputs[0], ...first.inputs] }, ...others] }), /unrecordable/)
})

test('sandbox resume keeps checksums and deduplicates previously recorded commands', () => {
  const sim = new MarketSession({ mode: 'sandbox' })
  const send = player(sim)
  send({ type: 'SET_TAX', payload: { bps: 225 } })
  const second = send({ type: 'SET_SUPPLY_STRATEGY', payload: { strategy: 'bulk_scavenger' } })
  sim.advance(501)
  const sealed = sim.takeReplaySegments()
  assert.equal(sealed.length, 2)
  const copy = new MarketSession(sim.options)
  for (const segment of sealed) applyReplaySegment(copy, JSON.parse(JSON.stringify(segment)))
  const tail = sim.exportReplay().segments[0]
  applyReplaySegment(copy, JSON.parse(JSON.stringify(tail)))
  assert.deepEqual(sim.checkpoint(), copy.checkpoint())
  const retry = copy.dispatch({ schemaVersion: 1, runId: copy.runId, commandId: 2,
    type: 'SET_SUPPLY_STRATEGY', payload: { strategy: 'bulk_scavenger' } })
  assert.deepEqual(retry, second)
  sim.advance(251)
  copy.advance(251)
  assert.deepEqual(sim.checkpoint(), copy.checkpoint())
  assert.throws(() => applyReplaySegment(copy, sealed[0]), /boundary/)
  const tampered = { ...sealed[0], end: { ...sealed[0].end, digest: '00000000' } }
  assert.throws(() => applyReplaySegment(new MarketSession(sim.options), tampered), /digest mismatch/)
})

test('all five speeds preserve one tick per callback and stopped callbacks cannot mutate a run', () => {
  let callback = () => {}
  let interval = 0
  const clock = new MarketClock((cb, ms) => { callback = cb; interval = ms; return () => {} })
  const send = (commandId: number, action: ActionV1) =>
    clock.dispatch({ schemaVersion: 1, runId: clock.run.runId, commandId, ...action })
  clock.start()
  assert.equal(interval, 2500)
  callback()
  assert.equal(clock.run.currentTick, 0)
  const old = callback
  let id = 0
  for (const [speed, milliseconds] of [[0.5, 5000], [1.5, 1667], [2, 1250], [5, 500]] as const) {
    assert.ok(send(++id, { type: 'SET_SPEED', payload: { speed } }).ok)
    assert.ok(Math.abs(interval - milliseconds) < 1)
  }
  send(++id, { type: 'RESUME', payload: {} })
  old()
  assert.equal(clock.run.currentTick, 0)
  callback()
  assert.equal(clock.run.currentTick, 1)
  clock.stop()
  callback()
  assert.equal(clock.run.currentTick, 1)
})
