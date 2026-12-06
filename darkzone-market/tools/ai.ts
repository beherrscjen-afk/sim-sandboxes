import type { ActionV1, SnapshotV1 } from '../src/index.js'
import { commodityIds } from '../src/game/catalog.js'
import { barterIds, supplyStrategies } from '../src/game/rules.js'
import { grokIntegration } from '../src/presentation/grok.js'
import { mockDecisionInterval } from '../src/presentation/mockPolicy.js'

export const grokPreset = Object.freeze({ baseURL: grokIntegration.baseURL, model: grokIntegration.model })
export const aiDecisionInterval = mockDecisionInterval

type AIAction = Extract<ActionV1, {
  type: 'BUY_NOW' | 'SELL_NOW' | 'LIST_ITEMS' | 'CANCEL_LISTING' | 'BARTER' | 'SET_SUPPLY_STRATEGY' | 'SET_REST'
}>

type Policy = (snapshot: SnapshotV1) => AIAction | null | Promise<AIAction | null>
type KeySet = readonly string[]

const isRecord = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value)
const has = (set: KeySet, value: unknown): value is string => typeof value === 'string' && set.includes(value)
const safe = (value: unknown, min: number, max = Number.MAX_SAFE_INTEGER): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= min && value <= max

export function parseAIAction(raw: unknown): AIAction | null {
  if (typeof raw !== 'string' || raw.length > 1024) return null
  try {
    const value: unknown = JSON.parse(raw)
    if (!isRecord(value) || Object.keys(value).length !== 2 || !isRecord(value.payload)) return null
    const p = value.payload
    const only = (...allowed: string[]) => Object.keys(p).every(key => allowed.includes(key))
    const assetId = commodityIds.find(id => id === p.assetId)
    switch (value.type) {
      case 'BUY_NOW':
      case 'SELL_NOW':
        if (!assetId || !safe(p.qty, 1, 10) || !only('assetId', 'qty', 'priceLimit') ||
            (p.priceLimit !== undefined && !safe(p.priceLimit, 1, 1_000_000))) return null
        return {
          type: value.type,
          payload: p.priceLimit === undefined
            ? { assetId, qty: p.qty }
            : { assetId, qty: p.qty, priceLimit: p.priceLimit },
        }
      case 'LIST_ITEMS':
        return assetId && safe(p.qty, 1, 10) && safe(p.price, 1, 1_000_000) && only('assetId', 'qty', 'price')
          ? { type: value.type, payload: { assetId, qty: p.qty, price: p.price } }
          : null
      case 'CANCEL_LISTING':
        return assetId && safe(p.orderId, 1) && only('assetId', 'orderId')
          ? { type: value.type, payload: { assetId, orderId: p.orderId } }
          : null
      case 'BARTER': {
        const offerId = barterIds.find(id => id === p.offerId)
        if (!offerId || !only('offerId', 'offerRevision') ||
            (p.offerRevision !== undefined && !safe(p.offerRevision, 0))) return null
        return { type: value.type, payload: p.offerRevision === undefined ? { offerId } : { offerId, offerRevision: p.offerRevision } }
      }
      case 'SET_SUPPLY_STRATEGY': {
        const strategy = supplyStrategies.find(id => id === p.strategy)
        return strategy && only('strategy') ? { type: value.type, payload: { strategy } } : null
      }
      case 'SET_REST':
        return only('resting') && typeof p.resting === 'boolean'
          ? { type: value.type, payload: { resting: p.resting } } : null
      default:
        return null
    }
  } catch {
    return null
  }
}

/** Keep the network prompt small and exclude player inventory, replay, and credentials. */
export function policyView(snapshot: SnapshotV1) {
  const ai = snapshot.ai
  if (!ai) return null
  return {
    tick: snapshot.tick,
    cash: ai.cash,
    stock: ai.stock,
    sellable: ai.sellable,
    resting: ai.resting,
    nextResting: ai.nextResting,
    restLockTick: ai.restLockTick,
    orders: ai.orders,
    markets: commodityIds.map(assetId => {
      const market = snapshot.markets[assetId]
      return { assetId, bid: market.bids[0]?.price, ask: market.asks[0]?.price, last: market.price,
        reference: market.officialPrice, minListing: market.minListingPrice, maxListing: market.maxListingPrice }
    }),
    contacts: snapshot.contacts.map(({ id, revision, inputs, output, cashFee }) => ({ id, revision, inputs, output, cashFee })),
  }
}

export { mockPolicy } from '../src/presentation/mockPolicy.js'

type Config = { baseURL: string; apiKey: string; model: string; timeoutMs?: number }

export function providerConfig(env: NodeJS.ProcessEnv): Config | null {
  const grok = !!env[grokIntegration.keyEnv]?.trim()
  const apiKey = env[grokIntegration.keyEnv]?.trim() || env.OPENAI_API_KEY?.trim()
  const model = env[grokIntegration.modelEnv]?.trim() || (grok ? grokPreset.model : '')
  if (!apiKey || !model) return null
  return { apiKey, model, baseURL: env[grokIntegration.baseURLEnv]?.trim() || (grok ? grokPreset.baseURL : 'https://api.openai.com/v1') }
}

async function boundedJSON(response: Response): Promise<unknown> {
  const reader = response.body?.getReader()
  if (!reader) return null
  let size = 0
  const decoder = new TextDecoder('utf-8', { fatal: true })
  let text = ''
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) return JSON.parse(text + decoder.decode()) as unknown
      size += value.byteLength
      if (size > 65_536) {
        void reader.cancel().catch(() => {})
        return null
      }
      text += decoder.decode(value, { stream: true })
    }
  } finally {
    reader.releaseLock()
  }
}

function completionContent(value: unknown): unknown {
  if (!isRecord(value) || !Array.isArray(value.choices)) return null
  const choice: unknown = value.choices[0]
  if (!isRecord(choice) || choice.finish_reason !== 'stop' || !isRecord(choice.message) ||
      choice.message.tool_calls || choice.message.refusal) return null
  return choice.message.content
}

export function fetchPolicy(config: Config, fetcher: typeof fetch = fetch): Policy {
  const endpoint = new URL(config.baseURL)
  const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(endpoint.hostname)
  if (endpoint.username || endpoint.password || endpoint.search || endpoint.hash ||
      (endpoint.protocol !== 'https:' && !(loopback && endpoint.protocol === 'http:')))
    throw new Error('Invalid provider base URL')
  endpoint.pathname = endpoint.pathname.replace(/\/+$/, '') + '/chat/completions'
  const timeout = config.timeoutMs ?? 4000
  if (!safe(timeout, 1, 30_000)) throw new Error('Invalid provider timeout')
  return async snapshot => {
    const view = policyView(snapshot)
    if (!view) return null
    try {
      const response = await fetcher(endpoint, {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + config.apiKey, 'Content-Type': 'application/json' },
        redirect: 'error',
        signal: AbortSignal.timeout(timeout),
        body: JSON.stringify({
          model: config.model,
          stream: false,
          messages: [{
            role: 'system',
            content: [
              'You trade fictional game goods; choose one action or return null.',
              'Return a JSON object with exactly two fields, type and payload.',
              'BUY_NOW or SELL_NOW: assetId, qty (1-10), optional priceLimit.',
              'LIST_ITEMS: assetId, qty (1-10), price. CANCEL_LISTING: assetId, orderId.',
              'BARTER: offerId, offerRevision. SET_SUPPLY_STRATEGY: strategy.',
              'SET_REST: resting boolean. Use sellable counts for listings and sales.',
              'Use only shown asset IDs, contact IDs and owned orders.',
              'Supply strategies: bulk_scavenger, balanced_runner, high_value_hunter.',
            ].join(' '),
          }, { role: 'user', content: JSON.stringify(view) }],
        }),
      })
      if (!response.ok) {
        void response.body?.cancel().catch(() => {})
        return null
      }
      return parseAIAction(completionContent(await boundedJSON(response)))
    } catch {
      return null
    }
  }
}

export type { AIAction, Policy }
