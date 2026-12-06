import { createInterface } from 'node:readline'
import { writeFile } from 'node:fs/promises'
import { pathToFileURL } from 'node:url'
import { MarketSession, type EventV1, type Mode } from '../src/index.js'
import { dictionaries, grokIntegration, isLanguage, type Language } from '../src/presentation/index.js'
import { aiDecisionInterval, fetchPolicy, mockPolicy, providerConfig, type AIAction, type Policy } from './ai.js'
import { helpText, parseInstruction } from './commands.js'
import { contactsText, eventText, leaderboardText, marketText, ordersText, receiptText, reportText, statusText, warehouseText } from './render.js'

type Options = { operation: 'play' | 'report'; lang: Language; mode: Mode; ai: 'off' | 'mock' | 'live'; seed?: number }

function launchOptions(argv: readonly string[]): Options {
  const operation = argv[0]
  if (operation !== 'play' && operation !== 'report') throw new Error('operation')
  const options: Options = { operation, lang: 'en', mode: operation === 'report' ? 'challenge' : 'sandbox', ai: 'off' }
  const seen = new Set<string>()
  for (let index = 1; index < argv.length; index++) {
    const flag = argv[index]
    if (seen.has(flag)) throw new Error('repeated option')
    seen.add(flag)
    if ((flag === '--mock-ai' || flag === '--live-ai') && options.ai === 'off') {
      if (flag === '--live-ai' && operation !== 'play') throw new Error('live AI is for play')
      options.ai = flag === '--mock-ai' ? 'mock' : 'live'
      continue
    }
    const value = argv[++index]
    if (flag === '--lang' && isLanguage(value)) options.lang = value
    else if (flag === '--mode' && (value === 'challenge' || value === 'sandbox') && operation === 'play') options.mode = value
    else if (flag === '--seed' && /^\d+$/.test(value) && Number(value) <= 0xffff_ffff) options.seed = Number(value)
    else throw new Error('invalid option')
  }
  return options
}

function runReport(run: MarketSession, options: Options) {
  const end = run.snapshot().endTick
  if (end === null) throw new Error('Expected a challenge')
  let cursor = 0
  let commandId = 0
  const upgrades: Extract<EventV1, {type: 'WAREHOUSE_EXPANDED'}>[] = []
  for (let tick = 1; tick <= end; tick++) {
    run.advance(1)
    if (options.ai === 'mock' && tick % aiDecisionInterval === 0 && tick < end) {
      const action = mockPolicy(run.snapshot())
      if (action) run.dispatchAI({ schemaVersion: 1, runId: run.runId, commandId: ++commandId, ...action })
    }
    const page = run.readEvents(run.runId, cursor)
    if (page.status !== 'ok') throw new Error('Missed report events')
    for (const event of page.events) if (event.type === 'WAREHOUSE_EXPANDED') upgrades.push(event)
    cursor = page.lastEventSeq
    run.audit()
  }
  console.log(reportText(run.snapshot(), options.lang, upgrades))
}

async function play(run: MarketSession, options: Options, policy?: Policy) {
  let lang = options.lang
  const labels = () => dictionaries[lang].labels
  const print = (message: string) => { console.log(message) }
  const terminal = !!process.stdin.isTTY && !!process.stdout.isTTY
  const reader = createInterface({ input: process.stdin, output: process.stdout, terminal, crlfDelay: Infinity })
  let commandId = 0
  let aiCommandId = 0
  let lastSample = 0
  let inFlight = false
  let closed = false
  let clock: NodeJS.Timeout | undefined
  let eventCursor = 0

  function humanEvent(event: EventV1) {
    if (event.type === 'TRADE') return event.payload.buyer === 'player' || event.payload.seller === 'player'
    if (event.type === 'COMMAND') return false
    if (event.type === 'BARTER_COMPLETED') return event.payload.actor === 'player' || event.payload.actor === 'ai'
    if ('id' in event.payload && String(event.payload.id).startsWith('npc')) return false
    return true
  }
  function readEvents() {
    const page = run.readEvents(run.runId, eventCursor)
    eventCursor = page.lastEventSeq
    if (page.status !== 'ok') return labels().resync
    const events = page.events.filter(humanEvent).slice(-12)
    return events.length ? events.map(e => eventText(e, lang)).join('\n') : labels().none
  }

  function tryAI() {
    if (!policy || inFlight || closed) return
    const snapshot = run.snapshot()
    if (snapshot.ended || snapshot.tick - lastSample < aiDecisionInterval) return
    lastSample = snapshot.tick
    inFlight = true
    const dispatch = (action: AIAction | null) => {
      const now = run.snapshot()
      if (!closed && action && !now.ended && now.tick - snapshot.tick < aiDecisionInterval)
        run.dispatchAI({ schemaVersion: 1, runId: run.runId, commandId: ++aiCommandId, ...action })
    }
    const decision = policy(snapshot)
    if (decision instanceof Promise) {
      void decision.then(dispatch).catch(() => {}).finally(() => { inFlight = false })
    } else {
      inFlight = false
      dispatch(decision)
    }
  }

  function stopClock() {
    if (clock) clearTimeout(clock)
    clock = undefined
  }

  function schedule() {
    stopClock()
    const current = run.snapshot()
    if (!current.running || current.ended || closed) return
    clock = setTimeout(() => {
      try {
        run.advance(1)
        tryAI()
        if (run.snapshot().ended) print(statusText(run.snapshot(), lang))
        else schedule()
      } catch {
        print(labels().engineFailed)
        process.exitCode = 1
        reader.close()
      }
    }, current.defaultTickIntervalMs / current.speed)
  }

  function prompt() {
    if (!terminal) return
    reader.setPrompt(labels().prompt + '> ')
    reader.prompt()
  }

  if (run.snapshot().running) run.dispatch({ schemaVersion: 1, runId: run.runId, commandId: ++commandId, type: 'PAUSE', payload: {} })
  print(labels().welcome)
  print(statusText(run.snapshot(), lang))
  prompt()
  try {
    for await (const line of reader) {
      if (!line.trim()) { prompt(); continue }
      const snapshot = run.snapshot()
      const input = parseInstruction(line, snapshot)
      if (input.kind === 'quit') break
      if (input.kind === 'language') {
        lang = input.lang
        print(labels().languageSet)
      } else if (input.kind === 'view') {
        const views = {
          help: () => helpText(lang), status: () => statusText(snapshot, lang),
          market: () => marketText(snapshot, lang), warehouse: () => warehouseText(snapshot, lang),
          orders: () => ordersText(snapshot, lang), contacts: () => contactsText(snapshot, lang),
          events: readEvents, rank: () => leaderboardText(snapshot, lang),
        }
        print(views[input.view]())
      } else if (input.kind === 'engine') {
        const action = input.action
        const receipt = run.dispatch({ schemaVersion: 1, runId: run.runId, commandId: ++commandId, ...action })
        print(receiptText(lang, receipt))
        if (action.type === 'STEP' && receipt.ok) tryAI()
        if (action.type === 'SET_SPEED' || action.type === 'PAUSE' || action.type === 'RESUME') schedule()
      } else if (input.kind === 'advance') {
        if (snapshot.running) print(labels().busy)
        else {
          for (let i = 0; i < input.steps && !run.snapshot().ended; i++) {
            run.advance(1)
            tryAI()
          }
          print(`${labels().advanced} ${run.snapshot().tick - snapshot.tick}`)
          print(statusText(run.snapshot(), lang))
        }
      } else if (input.kind === 'replay') {
        try {
          await writeFile(input.path, JSON.stringify(run.exportReplay()) + '\n', { flag: 'wx', encoding: 'utf8' })
          print(labels().replaySaved)
        } catch {
          print(labels().replayWriteFailed)
        }
      } else print(input.kind === 'invalid' ? labels().badInput : labels().unknownInput)
      prompt()
    }
  } finally {
    closed = true
    stopClock()
    reader.close()
  }
}

export async function main(argv: readonly string[]) {
  let lang: Language = 'en'
  const langFlag = argv.indexOf('--lang')
  const requestedLang = langFlag !== -1 ? argv[langFlag + 1] : undefined
  if (isLanguage(requestedLang)) lang = requestedLang
  let options: Options
  try {
    options = launchOptions(argv)
  } catch {
    console.error(dictionaries[lang].labels.badFlags)
    return 2
  }
  let policy: Policy | undefined
  if (options.ai === 'mock') policy = mockPolicy
  if (options.ai === 'live') {
    try {
      const config = providerConfig(process.env)
      if (!config) {
        console.log(grokIntegration.labels[lang].mock)
        policy = mockPolicy
      } else policy = fetchPolicy(config)
    } catch {
      console.error(dictionaries[lang].labels.aiConfig)
      return 2
    }
  }
  try {
    const run = new MarketSession({ mode: options.mode, seed: options.seed, ai: !!policy })
    if (options.operation === 'report') runReport(run, options)
    else await play(run, options, policy)
    return 0
  } catch {
    console.error(dictionaries[lang].labels.engineFailed)
    return 1
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  process.exitCode = await main(process.argv.slice(2))
