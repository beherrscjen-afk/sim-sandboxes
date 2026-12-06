import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import test from 'node:test'
import { MarketSession, commandReasons, type WorldEvent } from '../src/index.js'
import { commodityIds } from '../src/game/catalog.js'
import { barterIds, eventIds, supplyStrategies } from '../src/game/rules.js'
import { dictionaries, translateReason } from '../src/presentation/index.js'
import { fetchPolicy, grokPreset, mockPolicy, parseAIAction, policyView, providerConfig } from '../tools/ai.js'
import { helpText, parseInstruction } from '../tools/commands.js'
import { warehouseText } from '../tools/render.js'

test('both dictionaries cover every commodity, strategy, contact, event and command reason', () => {
  // Assert exact key coverage as well as natural-language text in both tables.
  const eventLabels = {
    TRADE: true, COMMAND: true, SUPPLY_DROP_SKIPPED: true, SUPPLY_DROP: true, CONTACT_REFRESH: true,
    BARTER_COMPLETED: true, WAREHOUSE_EXPANDED: true, EVENT_STARTED: true, EVENT_ENDED: true, CHALLENGE_ENDED: true,
    OPERATION_RESTED: true, PREPARATION: true, PUBLIC_REBATE: true,
  } as const satisfies Record<WorldEvent['type'], true>
  for (const lang of ['en', 'zh'] as const) {
    const { goods, labels, reasons } = dictionaries[lang]
    assert.deepEqual(Object.keys(goods).sort(), [...commodityIds].sort())
    for (const id of [...supplyStrategies, ...barterIds, ...eventIds, ...Object.keys(eventLabels) as WorldEvent['type'][]])
      assert(labels[id], id)
    for (const reason of commandReasons) {
      assert(reasons[reason], reason)
      assert.equal(translateReason(lang, reason), reasons[reason])
    }
    for (const value of [...Object.values(goods), ...Object.values(labels), ...Object.values(reasons)]) {
      assert(value.trim())
      if (lang === 'zh') assert.match(value, /\p{Script=Han}/u)
      else assert.doesNotMatch(value, /\p{Script=Han}/u)
    }
  }
})

test('localized interactive commands use item names and current placement or offer revisions', () => {
  const run = new MarketSession()
  const snapshot = run.snapshot()
  const medkit = snapshot.player.warehouse.items.find(v => v.assetId === 'field_medkit')!
  assert.deepEqual(parseInstruction('买入 野战医疗包 2 500', snapshot), {
    kind: 'engine', action: { type: 'BUY_NOW', payload: { assetId: 'field_medkit', qty: 2, priceLimit: 500 } },
  })
  assert.deepEqual(parseInstruction('休战 开启', snapshot), {
    kind: 'engine', action: { type: 'SET_REST', payload: { resting: true } },
  })
  assert.deepEqual(parseInstruction('倍速 0.5', snapshot), {
    kind: 'engine', action: { type: 'SET_SPEED', payload: { speed: 0.5 } },
  })
  assert.deepEqual(parseInstruction('buy "Field medkit" 2 500', snapshot), parseInstruction('买入 野战医疗包 2 500', snapshot))
  assert.deepEqual(parseInstruction(`移动 ${medkit.instanceId} 临时背包 0 0`, snapshot), {
    kind: 'engine', action: { type: 'MOVE_ITEM', payload: { instanceId: medkit.instanceId, zone: 'backpack', x: 0, y: 0, expectedRevision: medkit.revision } },
  })
  const contact = snapshot.contacts.find(v => v.id === 'special_offer')!
  assert.deepEqual(parseInstruction('兑换 限时特惠', snapshot), {
    kind: 'engine', action: { type: 'BARTER', payload: { offerId: 'special_offer', offerRevision: contact.revision } },
  })
  assert.deepEqual(parseInstruction('语言 en', snapshot), { kind: 'language', lang: 'en' })
  assert.deepEqual(parseInstruction('买入 野战医疗包 1.5', snapshot), { kind: 'invalid' })
  assert.deepEqual(parseInstruction('buy "Field medkit 2', snapshot), { kind: 'invalid' })
  assert.match(warehouseText(snapshot, 'zh'), /临时背包/)
  assert.match(helpText('zh'), /买入 <物资>/)
  assert.doesNotMatch(helpText('zh'), /Warehouse|Buy/)
})

test('AI response schema accepts only game market commands and sane integers', () => {
  const action = { type: 'SELL_NOW', payload: { assetId: 'field_medkit', qty: 1, priceLimit: 400 } }
  assert.deepEqual(parseAIAction(JSON.stringify(action)), action)
  for (const value of [
    null, 'null', '```json\n{}\n```', 'x'.repeat(1100),
    JSON.stringify({ type: 'TRIGGER_EVENT', payload: { event: 'TEMP_TAX' } }),
    JSON.stringify({ type: 'SET_TAX', payload: { bps: 0 } }),
    JSON.stringify({ type: 'REFRESH_CONTACT', payload: { offerId: 'special_offer' } }),
    JSON.stringify({ ...action, actor: 'player' }),
    JSON.stringify({ ...action, payload: { ...action.payload, qty: 1000 } }),
    JSON.stringify({ ...action, payload: { ...action.payload, qty: 1.5 } }),
  ]) assert.equal(parseAIAction(value), null)
})

test('mock AI can act as the companion without a model or network', () => {
  const run = new MarketSession({ ai: true })
  run.advance(24)
  const snapshot = run.snapshot()
  const action = mockPolicy(snapshot)
  assert(action)
  assert.deepEqual(mockPolicy(snapshot), action)
  assert.deepEqual(parseAIAction(JSON.stringify(action)), action)
  const receipt = run.dispatchAI({ schemaVersion: 1, runId: run.runId, commandId: 1, ...action })
  assert(receipt.ok, receipt.reason)
  run.audit()
  assert.equal(mockPolicy(new MarketSession().snapshot()), null)
})

test('native fetch adapter sends a minimal prompt, sanitizes output and skips timeout or rejection', async () => {
  const snapshot = new MarketSession({ ai: true }).snapshot()
  const config = { ...grokPreset, apiKey: 'test-placeholder', timeoutMs: 100 }
  const candidate = { type: 'BUY_NOW', payload: { assetId: 'field_medkit', qty: 1 } }
  const provider = fetchPolicy(config, async (url, options) => {
    assert.equal(String(url), 'https://api.x.ai/v1/chat/completions')
    assert.equal(options?.redirect, 'error')
    assert(options?.signal instanceof AbortSignal)
    const body = JSON.parse(String(options?.body))
    assert.equal(body.model, grokPreset.model)
    assert.equal(body.stream, false)
    assert.deepEqual(JSON.parse(body.messages[1].content), JSON.parse(JSON.stringify(policyView(snapshot))))
    assert(!('player' in JSON.parse(body.messages[1].content)))
    assert(!String(options?.body).includes(config.apiKey))
    return Response.json({ choices: [{ finish_reason: 'stop', message: { content: JSON.stringify(candidate) } }] })
  })
  assert.deepEqual(await provider(snapshot), candidate)

  const long = fetchPolicy(config, async () => new Response('x'.repeat(65_537)))
  assert.equal(await long(snapshot), null)
  const unavailable = fetchPolicy(config, async () => new Response(null, { status: 429 }))
  assert.equal(await unavailable(snapshot), null)
  const timeout = fetchPolicy({ ...config, timeoutMs: 10 }, async (_url, options) => {
    // Leave a referenced handle alive because AbortSignal.timeout is unref'ed in Node.
    const keepAlive = setTimeout(() => {}, 100)
    return new Promise((_, reject) => options!.signal!.addEventListener('abort', () => {
      clearTimeout(keepAlive)
      reject(options!.signal!.reason)
    }, { once: true }))
  })
  assert.equal(await timeout(snapshot), null)
  assert.throws(() => fetchPolicy({ ...config, baseURL: 'http://example.com/v1' }), /base URL/)
  assert.equal(providerConfig({}), null)
  assert.equal(providerConfig({ XAI_API_KEY: 'placeholder' })?.baseURL, grokPreset.baseURL)
})

test('Grok is the default xAI preset and absent credentials never create a live config', () => {
  assert.equal(providerConfig({ XAI_API_KEY: '  ' }), null)
  assert.deepEqual(providerConfig({ XAI_API_KEY: 'test-placeholder' }), { ...grokPreset, apiKey: 'test-placeholder' })
  assert.deepEqual(providerConfig({
    XAI_API_KEY: 'test-placeholder', MARKET_AI_MODEL: 'custom-model', MARKET_AI_BASE_URL: 'https://example.test/v1',
  }), { model: 'custom-model', baseURL: 'https://example.test/v1', apiKey: 'test-placeholder' })
})

function invokeCLI(...args: string[]) {
  const entry = fileURLToPath(new URL('../tools/cli.js', import.meta.url))
  return spawnSync(process.execPath, [entry, ...args], { encoding: 'utf8', input: scriptedInput, timeout: 30_000 })
}
const scriptedInput = ['帮助', '仓库', '移动 1 临时背包 0 0', '移动 1 主仓库 0 0', '整理',
  '盘口', '联络人', '倍速 5', '单步', '买入 野战医疗包 0', '天灾 断供 野战医疗包',
  '事件', '语言 en', 'status', 'quit', ''].join('\n')

test('CLI runs a Chinese play session and flips language without replacing the game state', () => {
  const result = invokeCLI('play', '--lang', 'zh')
  assert.equal(result.status, 0, result.stderr)
  for (const sample of ['主仓库', '联络人', '野战医疗包', '参数不正确', '断供', 'Language set to English.', 'Tick 1', '5×'])
    assert(result.stdout.includes(sample), sample)
  assert.equal(result.stderr, '')
})

test('CLI reports a whole challenge in Chinese with mock AI and English without it', () => {
  const zh = invokeCLI('report', '--lang', 'zh', '--mock-ai')
  assert.equal(zh.status, 0, zh.stderr)
  assert.match(zh.stdout, /挑战战报/)
  assert.match(zh.stdout, /账本守恒检查 通过/)
  assert.match(zh.stdout, /AI 陪玩/)
  assert.match(zh.stdout, /野战医疗包/)
  assert.match(zh.stdout, /360\/360/)
  assert.doesNotMatch(zh.stdout, /field_medkit|Warehouse|Challenge report/)
  const en = invokeCLI('report', '--lang', 'en')
  assert.equal(en.status, 0, en.stderr)
  assert.match(en.stdout, /Challenge report/)
  assert.match(en.stdout, /Ledger audit passed/)
  assert.doesNotMatch(en.stdout, /\p{Script=Han}/u)
})
