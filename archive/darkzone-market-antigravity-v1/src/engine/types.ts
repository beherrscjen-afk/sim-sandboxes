export type AssetId = 'RELIC' | 'CORE' | 'MEDS';

export const ASSET_IDS: readonly AssetId[] = ['RELIC', 'CORE', 'MEDS'] as const;

export interface AssetConfig {
  id: AssetId;
  ticker: string;
  name: string;
  category: string;
  initialPrice: number;
  minPrice: number;
  maxPrice: number;
  targetMarketInventory: number;
  cpiWeight: number;
}

export const ASSET_CONFIGS: Record<AssetId, AssetConfig> = {
  RELIC: {
    id: 'RELIC',
    ticker: 'RELIC',
    name: 'Apex Keycard',
    category: 'High-Risk Scarce',
    initialPrice: 1200,
    minPrice: 10,
    maxPrice: 500_000,
    targetMarketInventory: 120,
    cpiWeight: 1,
  },
  CORE: {
    id: 'CORE',
    ticker: 'CORE',
    name: 'Tactical Core',
    category: 'Mid-Risk Material',
    initialPrice: 320,
    minPrice: 5,
    maxPrice: 200_000,
    targetMarketInventory: 480,
    cpiWeight: 3,
  },
  MEDS: {
    id: 'MEDS',
    ticker: 'MEDS',
    name: 'Combat Stim',
    category: 'Base Consumable',
    initialPrice: 60,
    minPrice: 1,
    maxPrice: 50_000,
    targetMarketInventory: 2000,
    cpiWeight: 10,
  },
};

export type Side = 'BUY' | 'SELL';
export type OrderType = 'LIMIT' | 'MARKET';
export type AgentRole = 'PLAYER' | 'MM' | 'RAIDER' | 'SCALPER' | 'MOMENTUM' | 'TREASURY';
export type ShockType = 'QE_MINT' | 'DROP_HALVE' | 'TAX_DOUBLE' | 'PANIC_RUMOR';
export type SimSpeed = 1 | 2 | 5;
export type GrokMode = 'OFF' | 'LOCAL' | 'GROK_LIVE' | 'LOCAL_FALLBACK';
export type LiquidityStatus = 'HEALTHY' | 'SUPPORTED' | 'STRESSED' | 'EXHAUSTED';

export const PLAYER_ACCOUNT_ID = 'PLAYER';
export const TREASURY_ACCOUNT_ID = 'TREASURY';

export const MAX_CANDLES = 500;
export const MAX_TRADES = 100;
export const MAX_EVENTS = 100;
export const MAX_OPEN_ORDERS_PER_AGENT = 6;
export const CPI_WINDOW_TICKS = 50;
export const TAX_RECYCLE_INTERVAL = 20;
export const BASE_TAX_RATE_BPS = 200; // 2.00%
export const MAX_TAX_RATE_BPS = 3200; // 32.00%, strictly < 100%
export const SIM_BASE_UNIX_SEC = 1_700_000_000;
export const SIM_TICK_SECONDS = 60;

export const SHOCK_LIMITS: Record<
  ShockType,
  { maxStacks: number; durationTicks: number; label: string }
> = {
  QE_MINT: { maxStacks: 4, durationTicks: 100, label: 'QE Monetary Expansion' },
  DROP_HALVE: { maxStacks: 3, durationTicks: 100, label: 'Loot Drop Halved' },
  TAX_DOUBLE: { maxStacks: 3, durationTicks: 100, label: 'Trade Tax Doubled' },
  PANIC_RUMOR: { maxStacks: 3, durationTicks: 80, label: 'Market Panic Rumor' },
};

export type RejectReason =
  | 'INVALID_PRICE'
  | 'INVALID_QTY'
  | 'UNKNOWN_ACCOUNT'
  | 'INSUFFICIENT_FUNDS'
  | 'INSUFFICIENT_INVENTORY'
  | 'MAX_OPEN_ORDERS'
  | 'SELF_TRADE_PREVENTED'
  | 'EMPTY_BOOK'
  | 'ORDER_NOT_FOUND'
  | 'UNAUTHORIZED_CANCEL'
  | 'OVERFLOW_GUARD';

export type OrderStatus = 'FILLED' | 'PARTIAL' | 'OPEN' | 'CANCELLED' | 'REJECTED';

export interface Order {
  orderId: number;
  accountId: string;
  asset: AssetId;
  side: Side;
  orderType: OrderType;
  price: number; // integer >= 1 for LIMIT, 0 for MARKET
  originalQty: number;
  remainingQty: number;
  lockedTaxRateBps: number;
  createdTick: number;
  expiresAtTick: number | null;
  seq: number;
}

export interface Trade {
  tradeId: number;
  tick: number;
  time: number;
  asset: AssetId;
  price: number;
  qty: number;
  notional: number;
  tax: number;
  takerOrderId: number;
  makerOrderId: number;
  buyerId: string;
  sellerId: string;
  aggressorSide: Side;
}

export interface OrderReceipt {
  ok: boolean;
  orderId: number | null;
  status: OrderStatus;
  asset: AssetId;
  side: Side;
  orderType: OrderType;
  requestedQty: number;
  filledQty: number;
  remainingQty: number;
  restingQty: number;
  cancelledQty: number;
  totalNotional: number;
  totalTax: number;
  avgExecPrice: number | null;
  reason: RejectReason | null;
  message: string;
}

export interface CancelReceipt {
  ok: boolean;
  orderId: number;
  asset: AssetId;
  releasedQty: number;
  releasedCash: number;
  reason: RejectReason | null;
  message: string;
}

export interface Candle {
  tick: number;
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export interface DepthLevel {
  price: number;
  qty: number;
  orderCount: number;
  cumulativeQty: number;
}

export interface AssetMarketSnapshot {
  asset: AssetId;
  ticker: string;
  name: string;
  category: string;
  lastPrice: number;
  prevPrice: number;
  initialPrice: number;
  changeBps: number | null;
  tickChangeBps: number | null;
  highPrice: number;
  lowPrice: number;
  totalVolume: number;
  bestBid: number | null;
  bestAsk: number | null;
  spread: number | null;
  midPrice: number | null;
  emptyBookStreak: number;
  liquidityDepleted: boolean;
  producedTotal: number;
  consumedTotal: number;
  candles: readonly Candle[];
  recentTrades: readonly Trade[];
  bids: readonly DepthLevel[];
  asks: readonly DepthLevel[];
}

export interface ActiveShockSnapshot {
  type: ShockType;
  label: string;
  stacks: number;
  maxStacks: number;
  remainingTicks: number;
}

export interface MacroSnapshot {
  totalMoneySupply: number;
  initialMoneySupply: number;
  netMintedCash: number;
  treasuryCash: number;
  treasuryInventory: Record<AssetId, number>;
  cumulativeTaxCollected: number;
  cumulativeTaxRecycled: number;
  taxRateBps: number;
  effectiveDropRatePct: number;
  panicLevel: number;
  inflationRatePct: number | null;
  cpiIndex: number;
  giniCoefficient: number | null;
  liquidityStatus: LiquidityStatus;
  shocks: Record<ShockType, ActiveShockSnapshot>;
  leaderboard: readonly LeaderboardEntry[];
}

export interface LeaderboardEntry {
  accountId: string;
  role: AgentRole;
  equity: number;
  cash: number;
}

export interface StrategyPoint {
  tick: number;
  kellyEquity: number;
  aggroEquity: number;
}

export interface StrategyStats {
  name: 'KELLY' | 'AGGRO';
  initialCapital: number;
  equity: number;
  cash: number;
  frozenCash: number;
  peakEquity: number;
  maxDrawdownPct: number | null;
  bankrupt: boolean;
  bankruptCount: number;
  cohortSize: number;
  bankruptcyRatePct: number;
  raidsTaken: number;
  raidsSkipped: number;
  wins: number;
  losses: number;
  lastStakeFractionPct: number;
}

export interface StrategiesSnapshot {
  kelly: StrategyStats;
  aggro: StrategyStats;
  history: readonly StrategyPoint[];
  lastOpportunityProbPct: number;
  lastKellyEdgePct: number | null;
  lastNetOdds: number | null;
  totalOpportunities: number;
}

export interface PlayerOrderSummary {
  orderId: number;
  asset: AssetId;
  side: Side;
  price: number;
  originalQty: number;
  remainingQty: number;
  lockedTaxRateBps: number;
  createdTick: number;
}

export interface PlayerSnapshot {
  accountId: string;
  cash: number;
  frozenCash: number;
  inventory: Record<AssetId, number>;
  frozenInventory: Record<AssetId, number>;
  equity: number;
  initialEquity: number;
  pnl: number;
  pnlPct: number | null;
  openOrders: readonly PlayerOrderSummary[];
  lastReceipt: OrderReceipt | null;
}

export type EventLevel = 'INFO' | 'WARN' | 'SHOCK' | 'POLICY' | 'TRADE';

export interface EventLogItem {
  id: number;
  tick: number;
  level: EventLevel;
  category: string;
  message: string;
}

export interface GrokSnapshot {
  enabled: boolean;
  mode: GrokMode;
  hasApiKey: boolean;
  baseUrl: string;
  model: string;
  lastDecisionTick: number | null;
  lastAction: string;
  lastReason: string;
  lastError: string | null;
  liveRequestCount: number;
  liveSuccessCount: number;
}

export interface SimMetaSnapshot {
  runId: number;
  version: number;
  tick: number;
  seed: number;
  running: boolean;
  speed: SimSpeed;
  selectedAsset: AssetId;
}

export interface SimSnapshot {
  meta: SimMetaSnapshot;
  assets: Record<AssetId, AssetMarketSnapshot>;
  macro: MacroSnapshot;
  strategies: StrategiesSnapshot;
  player: PlayerSnapshot;
  events: readonly EventLogItem[];
  grok: GrokSnapshot;
}

export type SimCommand =
  | {
      type: 'PLACE_ORDER';
      accountId?: string;
      asset: AssetId;
      side: Side;
      orderType: OrderType;
      price?: number;
      qty: number;
    }
  | {
      type: 'CANCEL_ORDER';
      accountId?: string;
      asset: AssetId;
      orderId: number;
    }
  | {
      type: 'TRIGGER_SHOCK';
      shock: ShockType;
      delta?: 1 | -1;
      source?: 'USER' | 'GROK' | 'SYSTEM';
    }
  | {
      type: 'ADJUST_TAX_BPS';
      deltaBps: number;
      source?: 'GROK' | 'SYSTEM';
    }
  | {
      type: 'RECYCLE_TAX';
      source?: 'GROK' | 'SYSTEM';
    }
  | {
      type: 'TREASURY_SUPPORT';
      asset?: AssetId;
      source?: 'GROK' | 'SYSTEM';
    }
  | {
      type: 'SELECT_ASSET';
      asset: AssetId;
    };

export function assertSafeInt(value: number, label: string): number {
  if (!Number.isSafeInteger(value)) {
    throw new Error(`Unsafe or non-integer value for ${label}: ${value}`);
  }
  return value;
}

export function assertSafeNonNegInt(value: number, label: string): number {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new Error(`Invalid non-negative integer for ${label}: ${value}`);
  }
  return value;
}

export function computeTax(notional: number, taxRateBps: number): number {
  assertSafeNonNegInt(notional, 'notional');
  assertSafeNonNegInt(taxRateBps, 'taxRateBps');
  if (taxRateBps >= 10_000) {
    throw new Error(`Tax rate bps must be < 10000, got ${taxRateBps}`);
  }
  const result = Number((BigInt(notional) * BigInt(taxRateBps)) / 10_000n);
  return assertSafeNonNegInt(result, 'computedTax');
}

export function computeSafeNotional(price: number, qty: number): number {
  assertSafeNonNegInt(price, 'price');
  assertSafeNonNegInt(qty, 'qty');
  const prod = BigInt(price) * BigInt(qty);
  if (prod > BigInt(Number.MAX_SAFE_INTEGER)) {
    throw new Error(`Notional exceeds MAX_SAFE_INTEGER: ${prod.toString()}`);
  }
  return Number(prod);
}

/** Deterministic Mulberry32 PRNG */
export class SeededRng {
  private state: number;

  constructor(seed: number) {
    this.state = seed >>> 0 || 0x9e3779b9;
  }

  next(): number {
    let t = (this.state += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  }

  nextInt(minInclusive: number, maxInclusive: number): number {
    assertSafeInt(minInclusive, 'minInclusive');
    assertSafeInt(maxInclusive, 'maxInclusive');
    if (maxInclusive < minInclusive) {
      throw new Error(`Invalid range [${minInclusive}, ${maxInclusive}]`);
    }
    const span = maxInclusive - minInclusive + 1;
    return minInclusive + Math.floor(this.next() * span);
  }

  getState(): number {
    return this.state >>> 0;
  }
}
