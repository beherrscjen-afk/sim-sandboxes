import { MarketSession } from '../engine/session.js'
import { integer, keys, normalizeAction, record } from '../protocol/validate.js'
import { ENGINE_VERSION, RULES_VERSION, type CheckpointV1, type ReplaySegmentV1 } from '../protocol/v1.js'

function checkpoint(value: unknown): value is CheckpointV1 {
  return record(value) && keys(value, ['tick','digest']) && integer(value.tick, 0) &&
    typeof value.digest === 'string' && /^[0-9a-f]{8}$/.test(value.digest)
}

function equal(a: CheckpointV1, b: CheckpointV1) {
  return a.tick === b.tick && a.digest === b.digest
}

// Continuation operates on the previously validated run. Treat a run that throws as unusable.
export function applyReplaySegment(run: MarketSession, segment: unknown): asserts segment is ReplaySegmentV1 {
  if (!record(segment) || !keys(segment, ['index','start','inputs','end']) || !integer(segment.index, 0) ||
      !checkpoint(segment.start) || !checkpoint(segment.end) || !integer(segment.end.tick, segment.start.tick, segment.start.tick + 250) ||
      !equal(run.checkpoint(), segment.start) || !Array.isArray(segment.inputs) || segment.inputs.length > 1000)
    throw Error('Invalid replay segment boundary')

  const { start, end } = segment
  const normalized = segment.inputs.map(entry => {
    if (!record(entry) || !keys(entry, ['tick','commandId','actor','action']) || !integer(entry.tick, start.tick, end.tick) ||
        !integer(entry.commandId, 1) || (entry.actor !== 'player' && entry.actor !== 'ai') ||
        !record(entry.action) || !keys(entry.action, ['type','payload'])) throw Error('Invalid replay input')
    const action = normalizeAction(entry.action.type, entry.action.payload)
    if (!action) throw Error('Invalid replay action')
    return { tick: entry.tick, commandId: entry.commandId, actor: entry.actor, action }
  })
  for (const entry of normalized) {
    if (entry.tick < run.currentTick) throw Error('Replay input precedes current tick')
    run.advance(entry.tick - run.currentTick)
    const command = { schemaVersion: 1, runId: run.runId, commandId: entry.commandId, ...entry.action }
    const before = run.recordedCommandCount
    if (entry.actor === 'ai') run.dispatchAI(command)
    else run.dispatch(command)
    if (run.recordedCommandCount !== before + 1) throw Error('Replay includes an unrecordable command')
  }
  if (run.currentTick > segment.end.tick) throw Error('Replay steps passed segment end')
  run.advance(segment.end.tick - run.currentTick)
  if (!equal(run.checkpoint(), segment.end)) throw Error('Replay digest mismatch')
}

export function replay(input: unknown): MarketSession {
  if (!record(input) || !keys(input, ['schemaVersion','engineVersion','rulesVersion','options','segments','final','result','manualEventsTriggered']) ||
      input.schemaVersion !== 1 || input.engineVersion !== ENGINE_VERSION || input.rulesVersion !== RULES_VERSION ||
      !record(input.options) || !keys(input.options, ['mode','seed','ai']) ||
      (input.options.mode !== 'sandbox' && input.options.mode !== 'challenge') ||
      !integer(input.options.seed, 0, 0xffff_ffff) || typeof input.options.ai !== 'boolean' ||
      !checkpoint(input.final) || !Array.isArray(input.segments) || !input.segments.length ||
      typeof input.manualEventsTriggered !== 'boolean') throw Error('Invalid replay header')
  const run = new MarketSession({ mode: input.options.mode, seed: input.options.seed, ai: input.options.ai })
  for (const [index, segment] of input.segments.entries()) {
    if (segment?.index !== index) throw Error('Replay is missing a segment')
    applyReplaySegment(run, segment)
  }
  const view = run.snapshot()
  const result = view.ended ? view.leaderboard.player : null
  const reported = input.result
  const resultMatches = result === null ? reported === null : record(reported) &&
    reported.id === result.id && reported.rank === result.rank && reported.totalValue === result.totalValue &&
    reported.instantLiquidationValue === result.instantLiquidationValue
  if (!equal(run.checkpoint(), input.final) || view.manualEventsTriggered !== input.manualEventsTriggered || !resultMatches)
    throw Error('Invalid final replay result')
  run.audit()
  return run
}

export function replayJSON(json: string) {
  if (typeof json !== 'string' || json.length > 4_000_000) throw RangeError('Replay JSON exceeds input limit')
  return replay(JSON.parse(json))
}
