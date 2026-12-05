import type { LogEvent, Policy, PolicyConfig, PolicyError, Snapshot } from './types'

export function parseBias(content: unknown): number {
  // Exact one-field grammar also rejects duplicate JSON keys, wrappers and prose.
  const match =
    typeof content === 'string' &&
    content.length <= 128 &&
    /^\s*\{\s*"biasBps"\s*:\s*(-?(?:0|[1-9]\d?))\s*\}\s*$/.exec(content)
  if (!match || Math.abs(Number(match[1])) > 20) throw new Error('invalid policy')
  JSON.parse(content as string)
  return Number(match[1]) || 0
}

const MAX_RESPONSE_BYTES = 256 * 1024

async function readCompletion(response: Response): Promise<unknown> {
  const reader = response.body?.getReader()
  if (!reader) throw new Error('Missing completion body')
  const decoder = new TextDecoder('utf-8', { fatal: true })
  let bytes = 0
  let json = ''
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) return JSON.parse(json + decoder.decode())
      bytes += value.byteLength
      if (bytes > MAX_RESPONSE_BYTES) throw new Error('Completion body too large')
      json += decoder.decode(value, { stream: true })
    }
  } catch (error) {
    void reader.cancel().catch(() => {})
    throw error
  } finally {
    reader.releaseLock()
  }
}

type Result = { runId: number } & ({ bias: number } | { error: PolicyError | 'http'; status?: number })
function safeEndpoint(input: string): string {
  try {
    const url = new URL(input)
    const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
    if (url.username || url.password || url.hash || url.search) return ''
    if (url.protocol === 'https:' || (url.protocol === 'http:' && loopback)) return url.href
  } catch {
    // Invalid input leaves the deterministic policy active.
  }
  return ''
}

export class LlmPolicyAgent {
  #key = ''
  private active?: AbortController
  private timeout?: ReturnType<typeof setTimeout>
  private result?: Result
  private next = -Infinity
  private liveBias?: number
  status: Policy = { enabled: false, hasKey: false, mode: 'off', endpoint: '', model: '' }

  constructor(private log: LogEvent) {}

  configure({ enabled, key, endpoint, model }: PolicyConfig) {
    this.active?.abort()
    this.active = undefined
    clearTimeout(this.timeout)
    this.timeout = undefined
    this.result = undefined
    this.liveBias = undefined
    const url = endpoint === undefined ? this.status.endpoint : safeEndpoint(endpoint.trim())
    const selectedModel = model === undefined ? this.status.model : model.trim()
    if (key !== undefined) this.#key = url ? key.trim() : ''
    else if (url !== this.status.endpoint) this.#key = ''
    this.status = {
      enabled,
      hasKey: !!this.#key,
      mode: enabled ? 'local' : 'off',
      endpoint: url,
      model: selectedModel,
    }
    this.log({
      kind: 'policyStatus',
      status: !enabled
        ? 'off'
        : endpoint?.trim() && !url
          ? 'invalidEndpoint'
          : !this.#key
            ? 'missingKey'
            : !url || !selectedModel
              ? 'missingSettings'
              : 'ready',
    })
  }

  // Only the command phase may apply a completed request.
  process(runId: number) {
    const result = this.result
    this.result = undefined
    if (!result || result.runId !== runId) return
    if ('bias' in result) {
      this.liveBias = result.bias
      this.status = { ...this.status, mode: 'live' }
      this.log({ kind: 'policyLive', bias: result.bias })
    } else {
      this.liveBias = undefined
      this.status = { ...this.status, mode: 'local' }
      this.log({ kind: 'policyError', error: result.error, status: result.status })
    }
  }

  bias(inflation: number | null) {
    if (!this.status.enabled) return 0
    const rate = inflation !== null && Number.isFinite(inflation) ? inflation : 0
    return this.liveBias ?? (Math.max(-20, Math.min(20, Math.round(-100 * rate))) || 0)
  }

  request(snapshot: Snapshot, now = performance.now()) {
    if (
      !this.status.enabled ||
      !this.#key ||
      !this.status.endpoint ||
      !this.status.model ||
      this.active ||
      this.result ||
      now < this.next
    )
      return
    this.next = now + 60_000
    const controller = (this.active = new AbortController())
    const runId = snapshot.runId
    const finish = (result: Result) => {
      if (this.active !== controller) return
      this.result = result
      clearTimeout(this.timeout)
      this.timeout = undefined
      this.active = undefined
    }
    this.timeout = setTimeout(() => {
      finish({ runId, error: 'timeout' })
      controller.abort()
    }, 20_000)
    this.status = { ...this.status, mode: 'pending' }
    void (async () => {
      let error: PolicyError = 'network'
      try {
        const response = await fetch(this.status.endpoint, {
          method: 'POST',
          signal: controller.signal,
          redirect: 'error',
          credentials: 'omit',
          cache: 'no-store',
          headers: { Authorization: 'Bearer ' + this.#key, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            model: this.status.model,
            stream: false,
            messages: [
              {
                role: 'system',
                content:
                  'Stabilize a fictional market by tilting maker quotes. Return only {"biasBps":0} with an integer from -20 to 20. Positive raises quotes.',
              },
              {
                role: 'user',
                content: JSON.stringify({
                  prices: snapshot.markets.map((m) => m.price),
                  inflation: snapshot.macro.inflation,
                  liquidity: snapshot.macro.liquidity,
                }),
              },
            ],
          }),
        })
        if (!response.ok) {
          void response.body?.cancel().catch(() => {})
          return finish({ runId, error: 'http', status: response.status })
        }
        error = 'invalidResponse'
        const data = (await readCompletion(response)) as {
          choices?: {
            finish_reason?: unknown
            message?: {
              tool_calls?: unknown
              refusal?: unknown
              content?: unknown
            }
          }[]
        } | null
        const choice = Array.isArray(data?.choices) ? data.choices[0] : undefined
        if (choice?.finish_reason !== 'stop' || choice.message?.tool_calls || choice.message?.refusal)
          throw new Error()
        finish({ runId, bias: parseBias(choice.message?.content) })
      } catch {
        finish({ runId, error })
      }
    })()
  }
}
