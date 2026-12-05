import test from 'node:test'
import assert from 'node:assert/strict'
import { setImmediate } from 'node:timers/promises'
import { LlmPolicyAgent, parseBias } from '../src/engine/llmPolicyAgent'
import { SimController, type EventMessage } from '../src/engine'

const remote = {
  enabled: true,
  key: 'test-key',
  endpoint: 'https://gateway.example/v1/chat/completions',
  model: 'test-model',
}

function answer(content: string) {
  return Response.json({ choices: [{ finish_reason: 'stop', message: { content } }] })
}

test('single-field whitelist rejects injection, duplicates, unsafe values and extra keys', () => {
  assert.equal(parseBias(' { "biasBps": -20 } '), -20)
  assert.equal(parseBias('{"biasBps":-0}'), 0)
  for (const x of [
    null,
    {},
    '{}',
    '{"biasBps":"1"}',
    '{"biasBps":20.1}',
    '{"biasBps":21}',
    '{"biasBps":-21}',
    '{"biasBps":0,"biasBps":1}',
    '{"biasBps":0,"mint":1}',
    '{"biasBps":NaN}',
    '{"biasBps":1} extra',
  ])
    assert.throws(() => parseBias(x))
})

test('strictly bounds the completion body and rejects a malformed choices container', async (t) => {
  const logs: EventMessage[] = []
  const agent = new LlmPolicyAgent((event) => logs.push(event))
  const snapshot = new SimController().getSnapshot()
  let cancelled = false
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(new Uint8Array(256 * 1024 + 1))
    },
    cancel() {
      cancelled = true
    },
  })
  const replies = [
    new Response(body),
    Response.json({ choices: { 0: { finish_reason: 'stop', message: { content: '{"biasBps":1}' } } } }),
  ]
  t.mock.method(globalThis, 'fetch', async () => replies.shift()!)
  agent.configure(remote)
  for (const now of [0, 60_000]) {
    agent.request(snapshot, now)
    await setImmediate()
    agent.process(snapshot.runId)
    assert.equal(agent.status.mode, 'local')
    assert.deepEqual(logs.at(-1), { kind: 'policyError', error: 'invalidResponse', status: undefined })
  }
  assert.equal(cancelled, true)
  for (const value of [null, NaN, Infinity, -Infinity, 0]) assert.equal(agent.bias(value), 0)
})

test('live only after a valid response, wall-time cooldown and reasoned fallback', async (t) => {
  const s = new SimController().getSnapshot(),
    logs: EventMessage[] = []
  const p = new LlmPolicyAgent((x) => logs.push(x))
  const replies = [answer('{"biasBps":8}'), answer('{"biasBps":30}'), new Response('', { status: 401 })]
  const f = t.mock.method(globalThis, 'fetch', async (_input: unknown, _init?: RequestInit) => {
    const reply = replies.shift()
    if (!reply) throw new Error('secret')
    return reply
  })
  p.configure({ enabled: true, endpoint: remote.endpoint, model: remote.model })
  p.request(s, 0)
  assert.equal(p.status.mode, 'local')
  assert.equal(p.bias(0.1), -10)
  assert.equal(f.mock.callCount(), 0)
  p.configure(remote)
  for (let i = 0; i < 4; i++) {
    p.request(s, 60_000 * i)
    assert.equal(p.status.mode, 'pending')
    await setImmediate()
    p.process(s.runId)
    assert.equal(p.status.mode, i === 0 ? 'live' : 'local')
    assert.equal(p.bias(0.1), i === 0 ? 8 : -10)
    p.request(s, 60_000 * i + 59_999)
    assert.equal(f.mock.callCount(), i + 1)
  }
  for (const {
    arguments: [input, init],
  } of f.mock.calls) {
    assert.equal(input, remote.endpoint)
    assert.equal(JSON.parse(String(init?.body)).model, remote.model)
    assert.equal(new Headers(init?.headers).get('Authorization'), 'Bearer ' + remote.key)
  }
  assert.ok(logs.some((event) => event.kind === 'policyStatus' && event.status === 'missingKey'))
  assert.ok(logs.some((event) => event.kind === 'policyError' && event.error === 'invalidResponse'))
  assert.ok(
    logs.some((event) => event.kind === 'policyError' && event.error === 'http' && event.status === 401),
  )
  assert.ok(logs.some((event) => event.kind === 'policyError' && event.error === 'network'))
  assert.ok(!JSON.stringify(logs).includes(remote.key))
})

test('changing endpoints clears remembered credentials and unsafe endpoints stay local', (t) => {
  const logs: EventMessage[] = []
  const agent = new LlmPolicyAgent((event) => logs.push(event))
  const snapshot = new SimController().getSnapshot()
  const calls = t.mock.method(globalThis, 'fetch', async () => answer('{"biasBps":0}'))
  agent.configure(remote)
  agent.configure({ enabled: true, endpoint: remote.endpoint, model: 'different-model' })
  assert.equal(agent.status.hasKey, true)
  agent.configure({ enabled: true, endpoint: 'https://other.example/v1/chat/completions' })
  assert.equal(agent.status.hasKey, false)
  agent.request(snapshot, 0)
  assert.equal(calls.mock.callCount(), 0)
  for (const endpoint of [
    'http://remote.example/v1/chat/completions',
    'https://user:pass@gateway.example/v1/chat/completions',
  ]) {
    agent.configure({ ...remote, endpoint })
    assert.equal(agent.status.endpoint, '')
    assert.equal(agent.status.hasKey, false)
    assert.equal(agent.status.mode, 'local')
    assert.deepEqual(logs.at(-1), { kind: 'policyStatus', status: 'invalidEndpoint' })
    agent.request(snapshot, 0)
  }
  assert.equal(calls.mock.callCount(), 0)
})

test('timeout aborts, reset rejects late fetch even when transport ignores abort', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  let reply!: (response: Response) => void
  t.mock.method(
    globalThis,
    'fetch',
    () =>
      new Promise<Response>((resolve) => {
        reply = resolve
      }),
  )
  for (const reset of [false, true]) {
    const sim = new SimController()
    sim.configurePolicy(remote)
    sim.batch()
    assert.equal(sim.getSnapshot().policy.mode, 'pending')
    if (reset) sim.reset()
    else t.mock.timers.tick(20_000)
    reply(answer('{"biasBps":10}'))
    await setImmediate()
    sim.batch()
    const s = sim.getSnapshot()
    assert.equal(s.policy.mode, 'local')
    assert.ok(!JSON.stringify(s).includes(remote.key))
    if (!reset)
      assert.ok(
        s.events.some(({ message }) => message.kind === 'policyError' && message.error === 'timeout'),
      )
    sim.stop()
    assert.equal(sim.getSnapshot().policy.hasKey, false)
  }
})
