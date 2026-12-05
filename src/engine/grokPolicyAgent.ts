import {
  ASSET_IDS,
  AssetId,
  GrokMode,
  GrokSnapshot,
  ShockType,
  SimCommand,
  SimSnapshot,
} from './types.ts';

export const DEFAULT_GROK_URL = 'https://api.x.ai/v1/chat/completions';
export const DEFAULT_GROK_MODEL = 'grok-3-mini';
const MIN_LIVE_INTERVAL_MS = 6000;
const LOCAL_POLICY_CADENCE_TICKS = 25;
const LIVE_TIMEOUT_MS = 8000;

const VALID_SHOCKS: readonly ShockType[] = [
  'QE_MINT',
  'DROP_HALVE',
  'TAX_DOUBLE',
  'PANIC_RUMOR',
];

export interface GrokPolicyDecision {
  command: SimCommand | null;
  actionLabel: string;
  reason: string;
  usedLive: boolean;
}

export interface FetchResponseLike {
  ok: boolean;
  status: number;
  json: () => Promise<unknown>;
}

export interface AbortSignalLike {
  readonly aborted: boolean;
}

interface AbortControllerLike {
  readonly signal: AbortSignalLike;
  abort: () => void;
}

interface GlobalTimerEnv {
  setTimeout?: (cb: () => void, ms: number) => unknown;
  clearTimeout?: (handle: unknown) => void;
  AbortController?: new () => AbortControllerLike;
  fetch?: FetchLike;
}

export type FetchLike = (
  input: string,
  init?: {
    method?: string;
    headers?: Record<string, string>;
    body?: string;
    signal?: AbortSignalLike;
  },
) => Promise<FetchResponseLike>;

interface ParsedPolicyPayload {
  action: 'NOOP' | 'ADJUST_TAX_BPS' | 'TRIGGER_SHOCK' | 'RECYCLE_TAX' | 'TREASURY_SUPPORT';
  deltaBps?: number;
  shock?: ShockType;
  asset?: AssetId;
  reason: string;
}

export function validateGrokPolicyPayload(raw: unknown): ParsedPolicyPayload | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const action = obj.action;
  const reason =
    typeof obj.reason === 'string' && obj.reason.trim().length > 0
      ? obj.reason.trim().slice(0, 140)
      : 'Grok policy decision';

  if (action === 'NOOP') {
    return { action: 'NOOP', reason };
  }

  if (action === 'RECYCLE_TAX') {
    return { action: 'RECYCLE_TAX', reason };
  }

  if (action === 'ADJUST_TAX_BPS') {
    if (typeof obj.deltaBps !== 'number' || !Number.isFinite(obj.deltaBps)) return null;
    const rounded = Math.trunc(obj.deltaBps);
    if (rounded < -200 || rounded > 200) return null;
    return { action: 'ADJUST_TAX_BPS', deltaBps: rounded, reason };
  }

  if (action === 'TRIGGER_SHOCK') {
    if (typeof obj.shock !== 'string' || !VALID_SHOCKS.includes(obj.shock as ShockType)) {
      return null;
    }
    return { action: 'TRIGGER_SHOCK', shock: obj.shock as ShockType, reason };
  }

  if (action === 'TREASURY_SUPPORT') {
    if (obj.asset !== undefined) {
      if (typeof obj.asset !== 'string' || !ASSET_IDS.includes(obj.asset as AssetId)) {
        return null;
      }
      return { action: 'TREASURY_SUPPORT', asset: obj.asset as AssetId, reason };
    }
    return { action: 'TREASURY_SUPPORT', reason };
  }

  return null;
}

export function extractJsonFromText(text: string): unknown {
  const trimmed = text.trim();
  try {
    return JSON.parse(trimmed);
  } catch {
    const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
    if (fenced && fenced[1]) {
      try {
        return JSON.parse(fenced[1].trim());
      } catch {
        return null;
      }
    }
    const braceMatch = trimmed.match(/\{[\s\S]*\}/);
    if (braceMatch) {
      try {
        return JSON.parse(braceMatch[0]);
      } catch {
        return null;
      }
    }
    return null;
  }
}

export class GrokPolicyAgent {
  private enabled = true;
  private apiKey = '';
  private baseUrl = DEFAULT_GROK_URL;
  private model = DEFAULT_GROK_MODEL;
  private mode: GrokMode = 'LOCAL';

  private lastDecisionTick: number | null = null;
  private lastLocalEvalTick = -100;
  private lastLiveAttemptMs = 0;
  private inFlight = false;

  private lastAction = 'STANDBY';
  private lastReason = 'Local deterministic policy heuristic ready.';
  private lastError: string | null = null;
  private liveRequestCount = 0;
  private liveSuccessCount = 0;
  private activeRunId = 1;

  constructor(private readonly customFetcher?: FetchLike) {}

  setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    if (!enabled) {
      this.mode = 'OFF';
      this.lastAction = 'DISABLED';
      this.lastReason = 'AI Policy Governor disabled by operator.';
    } else {
      this.mode = this.apiKey ? 'LOCAL' : 'LOCAL';
      this.lastAction = 'STANDBY';
      this.lastReason = this.apiKey
        ? 'Live key loaded in memory; awaiting next policy window.'
        : 'Running local deterministic policy rules (no API key).';
      this.lastError = null;
    }
  }

  setConfig(config: { apiKey?: string; baseUrl?: string; model?: string }): void {
    if (config.apiKey !== undefined) {
      this.apiKey = config.apiKey.trim();
    }
    if (config.baseUrl !== undefined) {
      const cleanUrl = config.baseUrl.trim();
      this.baseUrl = cleanUrl.length > 0 ? cleanUrl : DEFAULT_GROK_URL;
    }
    if (config.model !== undefined) {
      const cleanModel = config.model.trim();
      this.model = cleanModel.length > 0 ? cleanModel : DEFAULT_GROK_MODEL;
    }
    if (!this.enabled) {
      this.mode = 'OFF';
      return;
    }
    this.mode = 'LOCAL';
    this.lastError = null;
    this.lastReason = this.apiKey
      ? 'Memory API key updated; awaiting live policy verification.'
      : 'Cleared API key; running local deterministic policy rules.';
  }

  resetRunState(runId: number): void {
    this.activeRunId = runId;
    this.lastDecisionTick = null;
    this.lastLocalEvalTick = -100;
    this.inFlight = false;
    this.lastError = null;
    this.mode = this.enabled ? 'LOCAL' : 'OFF';
    this.lastAction = this.enabled ? 'STANDBY' : 'DISABLED';
    this.lastReason = this.enabled
      ? this.apiKey
        ? 'Run reset; live Grok awaiting next policy check.'
        : 'Run reset; local policy heuristic active.'
      : 'AI Policy Governor disabled.';
  }

  getSnapshot(): GrokSnapshot {
    return {
      enabled: this.enabled,
      mode: this.mode,
      hasApiKey: this.apiKey.length > 0,
      baseUrl: this.baseUrl,
      model: this.model,
      lastDecisionTick: this.lastDecisionTick,
      lastAction: this.lastAction,
      lastReason: this.lastReason,
      lastError: this.lastError,
      liveRequestCount: this.liveRequestCount,
      liveSuccessCount: this.liveSuccessCount,
    };
  }

  evaluateLocalPolicy(snapshot: SimSnapshot): GrokPolicyDecision {
    const { macro, assets, meta } = snapshot;

    // 1. If any asset is experiencing empty book stress, intervene with Treasury liquidity
    const stressedAsset = ASSET_IDS.find((a) => assets[a].emptyBookStreak >= 2);
    if (stressedAsset && macro.treasuryCash >= 8000) {
      return {
        command: { type: 'TREASURY_SUPPORT', asset: stressedAsset, source: 'GROK' },
        actionLabel: `TREASURY_SUPPORT(${stressedAsset})`,
        reason: `Local policy: ${stressedAsset} book thin (${assets[stressedAsset].emptyBookStreak}t).`,
        usedLive: false,
      };
    }

    // 2. If inflation is elevated, cool demand slightly with bounded tax hike
    if (macro.inflationRatePct !== null && macro.inflationRatePct > 8 && macro.taxRateBps < 800) {
      return {
        command: { type: 'ADJUST_TAX_BPS', deltaBps: 50, source: 'GROK' },
        actionLabel: 'ADJUST_TAX(+50bps)',
        reason: `Local policy: CPI inflation ${macro.inflationRatePct.toFixed(1)}% > 8%, tightening tax +50 bps.`,
        usedLive: false,
      };
    }

    // 3. If deflationary or tax elevated with panic, ease tax and recycle treasury surplus
    if (
      (macro.inflationRatePct !== null && macro.inflationRatePct < -5 && macro.taxRateBps > 150) ||
      (macro.panicLevel > 0 && macro.taxRateBps > 200)
    ) {
      return {
        command: { type: 'ADJUST_TAX_BPS', deltaBps: -50, source: 'GROK' },
        actionLabel: 'ADJUST_TAX(-50bps)',
        reason: `Local policy: easing friction -50 bps at tick ${meta.tick} to stabilize turnover.`,
        usedLive: false,
      };
    }

    // 4. Recycle excess treasury reserves when accumulated
    if (macro.treasuryCash > 95_000) {
      return {
        command: { type: 'RECYCLE_TAX', source: 'GROK' },
        actionLabel: 'RECYCLE_TAX',
        reason: `Local policy: Treasury cash ${macro.treasuryCash.toLocaleString()} CR recycled to Raiders.`,
        usedLive: false,
      };
    }

    return {
      command: null,
      actionLabel: 'HOLD',
      reason: `Local policy: macro balanced at tick ${meta.tick}.`,
      usedLive: false,
    };
  }

  /**
   * Synchronous policy step for deterministic simulation loop; schedules optional live Grok call
   * without ever blocking the tick loop.
   */
  maybeStepPolicy(
    snapshot: SimSnapshot,
    nowMs: number,
    onAsyncCommand: (runId: number, cmd: SimCommand | null, logMsg?: string) => void,
  ): { command: SimCommand | null; changed: boolean } {
    if (!this.enabled) {
      return { command: null, changed: false };
    }

    const tick = snapshot.meta.tick;
    if (tick === 0 || tick - this.lastLocalEvalTick < LOCAL_POLICY_CADENCE_TICKS) {
      return { command: null, changed: false };
    }
    this.lastLocalEvalTick = tick;

    // If API key is present and live rate limit allows, dispatch non-blocking live Grok request
    if (this.apiKey && !this.inFlight && nowMs - this.lastLiveAttemptMs >= MIN_LIVE_INTERVAL_MS) {
      this.dispatchLiveRequest(snapshot, nowMs, onAsyncCommand);
      return { command: null, changed: true };
    }

    // Run deterministic local heuristic if not currently in verified live mode
    if (this.mode !== 'GROK_LIVE') {
      const decision = this.evaluateLocalPolicy(snapshot);
      this.lastDecisionTick = tick;
      this.lastAction = decision.actionLabel;
      this.lastReason = decision.reason;
      return { command: decision.command, changed: true };
    }

    return { command: null, changed: false };
  }

  private dispatchLiveRequest(
    snapshot: SimSnapshot,
    nowMs: number,
    onAsyncCommand: (runId: number, cmd: SimCommand | null, logMsg?: string) => void,
  ): void {
    const g = globalThis as unknown as GlobalTimerEnv;
    const fetcher =
      this.customFetcher ?? (g.fetch ? (g.fetch.bind(globalThis) as FetchLike) : undefined);

    const capturedRunId = snapshot.meta.runId;
    const capturedTick = snapshot.meta.tick;

    if (!fetcher) {
      this.mode = 'LOCAL_FALLBACK';
      this.lastError = 'Fetch API unavailable in runtime; using local policy.';
      const fallback = this.evaluateLocalPolicy(snapshot);
      this.lastDecisionTick = capturedTick;
      this.lastAction = fallback.actionLabel;
      this.lastReason = fallback.reason;
      onAsyncCommand(capturedRunId, fallback.command, this.lastError);
      return;
    }

    this.inFlight = true;
    this.lastLiveAttemptMs = nowMs;
    this.liveRequestCount += 1;

    const controller = g.AbortController ? new g.AbortController() : null;
    const timer =
      controller !== null && g.setTimeout
        ? g.setTimeout(() => {
            controller.abort();
          }, LIVE_TIMEOUT_MS)
        : null;

    const promptSummary = {
      tick: snapshot.meta.tick,
      taxRateBps: snapshot.macro.taxRateBps,
      inflationRatePct: snapshot.macro.inflationRatePct,
      liquidityStatus: snapshot.macro.liquidityStatus,
      treasuryCash: snapshot.macro.treasuryCash,
      prices: {
        RELIC: snapshot.assets.RELIC.lastPrice,
        CORE: snapshot.assets.CORE.lastPrice,
        MEDS: snapshot.assets.MEDS.lastPrice,
      },
      kellyEquity: snapshot.strategies.kelly.equity,
      aggroEquity: snapshot.strategies.aggro.equity,
    };

    const body = JSON.stringify({
      model: this.model,
      temperature: 0.1,
      max_tokens: 180,
      messages: [
        {
          role: 'system',
          content:
            'You are an economic policy governor for Darkzone Market Sim. Respond ONLY with strict JSON matching one of: {"action":"NOOP","reason":"..."}, {"action":"ADJUST_TAX_BPS","deltaBps":integer in [-200,200],"reason":"..."}, {"action":"RECYCLE_TAX","reason":"..."}, {"action":"TREASURY_SUPPORT","asset":"RELIC|CORE|MEDS","reason":"..."}, {"action":"TRIGGER_SHOCK","shock":"QE_MINT|DROP_HALVE|TAX_DOUBLE|PANIC_RUMOR","reason":"..."}.',
        },
        {
          role: 'user',
          content: `Current market state: ${JSON.stringify(promptSummary)}`,
        },
      ],
    });

    fetcher(this.baseUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${this.apiKey}`,
      },
      body,
      signal: controller?.signal,
    })
      .then(async (res) => {
        if (!res.ok) {
          throw new Error(`HTTP ${res.status}`);
        }
        const json = (await res.json()) as {
          choices?: Array<{ message?: { content?: string } }>;
        };
        const content = json?.choices?.[0]?.message?.content;
        if (typeof content !== 'string') {
          throw new Error('Malformed Grok completion payload');
        }
        const parsed = validateGrokPolicyPayload(extractJsonFromText(content));
        if (!parsed) {
          throw new Error('Grok response failed strict whitelist validation');
        }
        return parsed;
      })
      .then((parsed) => {
        if (timer !== null && g.clearTimeout) g.clearTimeout(timer);
        if (capturedRunId !== this.activeRunId) return;
        this.inFlight = false;

        let cmd: SimCommand | null = null;
        if (parsed.action === 'ADJUST_TAX_BPS') {
          cmd = { type: 'ADJUST_TAX_BPS', deltaBps: parsed.deltaBps!, source: 'GROK' };
        } else if (parsed.action === 'TRIGGER_SHOCK') {
          cmd = { type: 'TRIGGER_SHOCK', shock: parsed.shock!, source: 'GROK' };
        } else if (parsed.action === 'RECYCLE_TAX') {
          cmd = { type: 'RECYCLE_TAX', source: 'GROK' };
        } else if (parsed.action === 'TREASURY_SUPPORT') {
          cmd = { type: 'TREASURY_SUPPORT', asset: parsed.asset, source: 'GROK' };
        }

        this.mode = 'GROK_LIVE';
        this.liveSuccessCount += 1;
        this.lastError = null;
        this.lastDecisionTick = capturedTick;
        this.lastAction = parsed.action;
        this.lastReason = parsed.reason;
        onAsyncCommand(capturedRunId, cmd, `Grok Live executed ${parsed.action}: ${parsed.reason}`);
      })
      .catch((err: unknown) => {
        if (timer !== null && g.clearTimeout) g.clearTimeout(timer);
        if (capturedRunId !== this.activeRunId) return;
        this.inFlight = false;

        const errMsg = err instanceof Error ? err.message : 'Network/CORS error';
        this.mode = 'LOCAL_FALLBACK';
        this.lastError = `Grok fallback (${errMsg})`;
        const fallback = this.evaluateLocalPolicy(snapshot);
        this.lastDecisionTick = capturedTick;
        this.lastAction = fallback.actionLabel;
        this.lastReason = `${fallback.reason} [Fallback: ${errMsg}]`;
        onAsyncCommand(
          capturedRunId,
          fallback.command,
          `Grok Live unavailable (${errMsg}); switched to local policy fallback.`,
        );
      });
  }
}
