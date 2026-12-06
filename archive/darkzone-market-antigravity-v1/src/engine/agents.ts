import { Ledger } from './ledger.ts';
import { OrderBook } from './orderBook.ts';
import {
  ASSET_CONFIGS,
  ASSET_IDS,
  AssetId,
  MAX_OPEN_ORDERS_PER_AGENT,
  PLAYER_ACCOUNT_ID,
  SeededRng,
  StrategiesSnapshot,
  StrategyPoint,
  StrategyStats,
  assertSafeNonNegInt,
} from './types.ts';

export const MM_ACCOUNTS: Record<AssetId, readonly string[]> = {
  RELIC: ['MM_RELIC_1', 'MM_RELIC_2'],
  CORE: ['MM_CORE_1', 'MM_CORE_2'],
  MEDS: ['MM_MEDS_1', 'MM_MEDS_2'],
};

export const RAIDER_IDS = [
  'RAIDER_1',
  'RAIDER_2',
  'RAIDER_3',
  'RAIDER_4',
  'RAIDER_5',
  'RAIDER_6',
] as const;

export const SCALPER_IDS = ['SCALPER_1', 'SCALPER_2', 'SCALPER_3'] as const;
export const MOMENTUM_IDS = ['MOMENTUM_1', 'MOMENTUM_2', 'MOMENTUM_3'] as const;

interface MmProfile {
  asset: AssetId;
  targetInv: number;
  halfSpreadBps: number;
  quoteSize: number;
  tickOffset: number;
}

const MM_PROFILES: Record<string, MmProfile> = {
  MM_RELIC_1: { asset: 'RELIC', targetInv: 24, halfSpreadBps: 130, quoteSize: 1, tickOffset: 10 },
  MM_RELIC_2: { asset: 'RELIC', targetInv: 24, halfSpreadBps: 240, quoteSize: 2, tickOffset: 22 },
  MM_CORE_1: { asset: 'CORE', targetInv: 80, halfSpreadBps: 120, quoteSize: 3, tickOffset: 3 },
  MM_CORE_2: { asset: 'CORE', targetInv: 80, halfSpreadBps: 220, quoteSize: 5, tickOffset: 7 },
  MM_MEDS_1: { asset: 'MEDS', targetInv: 350, halfSpreadBps: 150, quoteSize: 10, tickOffset: 1 },
  MM_MEDS_2: { asset: 'MEDS', targetInv: 350, halfSpreadBps: 260, quoteSize: 15, tickOffset: 2 },
};

const SCALPER_MAX_POS: Record<AssetId, number> = {
  RELIC: 10,
  CORE: 35,
  MEDS: 120,
};

const MOMENTUM_MAX_POS: Record<AssetId, number> = {
  RELIC: 12,
  CORE: 40,
  MEDS: 140,
};

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

export function initializeEconomyAccounts(ledger: Ledger): {
  qeRecipients: string[];
  playerInitialEquity: number;
} {
  // Player account
  ledger.createAccount(PLAYER_ACCOUNT_ID, 'PLAYER', 50_000, {
    RELIC: 2,
    CORE: 10,
    MEDS: 30,
  });

  const markPrices: Record<AssetId, number> = {
    RELIC: ASSET_CONFIGS.RELIC.initialPrice,
    CORE: ASSET_CONFIGS.CORE.initialPrice,
    MEDS: ASSET_CONFIGS.MEDS.initialPrice,
  };
  const playerInitialEquity = ledger.getAccountEquity(PLAYER_ACCOUNT_ID, markPrices);

  // Market makers (2 per asset)
  ledger.createAccount('MM_RELIC_1', 'MM', 180_000, { RELIC: 24 });
  ledger.createAccount('MM_RELIC_2', 'MM', 180_000, { RELIC: 24 });
  ledger.createAccount('MM_CORE_1', 'MM', 140_000, { CORE: 80 });
  ledger.createAccount('MM_CORE_2', 'MM', 140_000, { CORE: 80 });
  ledger.createAccount('MM_MEDS_1', 'MM', 100_000, { MEDS: 350 });
  ledger.createAccount('MM_MEDS_2', 'MM', 100_000, { MEDS: 350 });

  // Raiders
  for (const id of RAIDER_IDS) {
    ledger.createAccount(id, 'RAIDER', 22_000, { RELIC: 1, CORE: 4, MEDS: 10 });
  }

  // Scalpers (Arbitrageurs)
  for (const id of SCALPER_IDS) {
    ledger.createAccount(id, 'SCALPER', 28_000, { RELIC: 2, CORE: 8, MEDS: 30 });
  }

  // Momentum traders
  for (const id of MOMENTUM_IDS) {
    ledger.createAccount(id, 'MOMENTUM', 28_000, { RELIC: 2, CORE: 8, MEDS: 30 });
  }

  const qeRecipients = [
    PLAYER_ACCOUNT_ID,
    ...MM_ACCOUNTS.RELIC,
    ...MM_ACCOUNTS.CORE,
    ...MM_ACCOUNTS.MEDS,
    ...RAIDER_IDS,
    ...SCALPER_IDS,
    ...MOMENTUM_IDS,
  ];

  return { qeRecipients, playerInitialEquity };
}

interface StrategyMember {
  cash: number;
  frozenCash: number;
  peakEquity: number;
  maxDrawdownBps: number;
  bankrupt: boolean;
  raidsTaken: number;
  raidsSkipped: number;
  wins: number;
  losses: number;
  lastStakeFractionBps: number;
  pendingOpportunity: {
    stake: number;
    netWinRate: number;
    lossRate: number;
  } | null;
}

const STRATEGY_COHORT_SIZE = 16;
const STRATEGY_INITIAL_CAPITAL = 10_000;
const STRATEGY_BANKRUPT_THRESHOLD = 250;
const STRATEGY_MAX_STAKE = 350_000;
const KELLY_MAX_FRACTION = 0.25;
const STRATEGY_RAID_INTERVAL = 10;
const STRATEGY_HISTORY_LIMIT = 240;

export class StrategyBenchmark {
  private readonly kellyCohort: StrategyMember[] = [];
  private readonly aggroCohort: StrategyMember[] = [];
  private history: StrategyPoint[] = [];
  private lastOpportunityProbPct = 58;
  private lastKellyEdgePct: number | null = null;
  private lastNetOdds: number | null = null;
  private totalOpportunities = 0;

  constructor() {
    for (let i = 0; i < STRATEGY_COHORT_SIZE; i += 1) {
      this.kellyCohort.push(this.newMember());
      this.aggroCohort.push(this.newMember());
    }
    this.history.push({
      tick: 0,
      kellyEquity: STRATEGY_INITIAL_CAPITAL,
      aggroEquity: STRATEGY_INITIAL_CAPITAL,
    });
  }

  private newMember(): StrategyMember {
    return {
      cash: STRATEGY_INITIAL_CAPITAL,
      frozenCash: 0,
      peakEquity: STRATEGY_INITIAL_CAPITAL,
      maxDrawdownBps: 0,
      bankrupt: false,
      raidsTaken: 0,
      raidsSkipped: 0,
      wins: 0,
      losses: 0,
      lastStakeFractionBps: 0,
      pendingOpportunity: null,
    };
  }

  private getEquity(m: StrategyMember): number {
    return assertSafeNonNegInt(m.cash + m.frozenCash, 'strategyEquity');
  }

  private updateRiskMetrics(m: StrategyMember): void {
    const equity = this.getEquity(m);
    if (equity > m.peakEquity) {
      m.peakEquity = equity;
    }
    if (m.peakEquity > 0) {
      const ddBps = Math.floor(((m.peakEquity - equity) * 10_000) / m.peakEquity);
      if (ddBps > m.maxDrawdownBps) {
        m.maxDrawdownBps = ddBps;
      }
    }
    if (equity < STRATEGY_BANKRUPT_THRESHOLD) {
      m.bankrupt = true;
    }
  }

  step(
    tick: number,
    rng: SeededRng,
    taxRateBps: number,
    dropMultiplier: number,
    panicLevel: number,
  ): void {
    const phase = tick % STRATEGY_RAID_INTERVAL;

    // Phase 1 (tick % 10 === 5): Launch raid & freeze stake in escrow
    if (phase === 5) {
      const winProb = clamp(0.6 - 0.06 * panicLevel, 0.2, 0.85);
      const grossWinReturn = 0.95 * dropMultiplier;
      const supplyFee = 0.07;
      const expectedTax = taxRateBps / 10_000;
      const netWinRate = grossWinReturn - supplyFee - expectedTax;
      const lossRate = 0.85;

      const edge = winProb * netWinRate - (1 - winProb) * lossRate;
      this.lastOpportunityProbPct = Math.round(winProb * 1000) / 10;
      this.lastKellyEdgePct = Math.round(edge * 1000) / 10;
      this.lastNetOdds = netWinRate > 0 ? Math.round((netWinRate / lossRate) * 1000) / 1000 : null;
      this.totalOpportunities += 1;

      const kellyRaw =
        edge > 0 && netWinRate > 0 ? edge / (lossRate * netWinRate) : 0;
      const kellyFraction = clamp(kellyRaw, 0, KELLY_MAX_FRACTION);

      for (let i = 0; i < STRATEGY_COHORT_SIZE; i += 1) {
        const km = this.kellyCohort[i];
        const am = this.aggroCohort[i];

        // Kelly member
        if (!km.bankrupt) {
          if (edge <= 0 || kellyFraction <= 0) {
            km.raidsSkipped += 1;
            km.lastStakeFractionBps = 0;
          } else {
            const stake = Math.min(STRATEGY_MAX_STAKE, Math.floor(km.cash * kellyFraction));
            if (stake > 0 && km.cash >= stake) {
              km.cash -= stake;
              km.frozenCash += stake;
              km.raidsTaken += 1;
              km.lastStakeFractionBps = Math.round(kellyFraction * 10_000);
              km.pendingOpportunity = { stake, netWinRate, lossRate };
            } else {
              km.raidsSkipped += 1;
            }
          }
          this.updateRiskMetrics(km);
        }

        // Aggressive member: deploys 100% of available raid budget (safety-capped only against overflow)
        if (!am.bankrupt) {
          const stake = Math.min(STRATEGY_MAX_STAKE, am.cash);
          if (stake > 0) {
            am.cash -= stake;
            am.frozenCash += stake;
            am.raidsTaken += 1;
            am.lastStakeFractionBps = 10_000;
            am.pendingOpportunity = { stake, netWinRate, lossRate };
          } else {
            am.raidsSkipped += 1;
          }
          this.updateRiskMetrics(am);
        }
      }
      return;
    }

    // Phase 2 (tick % 10 === 0, tick > 0): Resolve deployed raids with IDENTICAL RNG draw per pair!
    if (phase === 0 && tick > 0) {
      const winProb = clamp(0.6 - 0.06 * panicLevel, 0.2, 0.85);
      for (let i = 0; i < STRATEGY_COHORT_SIZE; i += 1) {
        const draw = rng.next();
        const isWin = draw < winProb;

        this.resolveMember(this.kellyCohort[i], isWin);
        this.resolveMember(this.aggroCohort[i], isWin);
      }

      const primaryKellyEq = this.getEquity(this.kellyCohort[0]);
      const primaryAggroEq = this.getEquity(this.aggroCohort[0]);
      this.history.push({
        tick,
        kellyEquity: primaryKellyEq,
        aggroEquity: primaryAggroEq,
      });
      if (this.history.length > STRATEGY_HISTORY_LIMIT) {
        this.history = this.history.slice(-STRATEGY_HISTORY_LIMIT);
      }
    }
  }

  private resolveMember(m: StrategyMember, isWin: boolean): void {
    const opp = m.pendingOpportunity;
    if (!opp) {
      this.updateRiskMetrics(m);
      return;
    }
    m.pendingOpportunity = null;
    const { stake, netWinRate, lossRate } = opp;
    m.frozenCash = assertSafeNonNegInt(m.frozenCash - stake, 'strategyFrozenCash');

    if (isWin) {
      m.wins += 1;
      if (netWinRate >= 0) {
        const profit = Math.round(stake * netWinRate);
        m.cash = assertSafeNonNegInt(m.cash + stake + profit, 'strategyWinCash');
      } else {
        const cost = Math.min(stake, Math.round(stake * -netWinRate));
        m.cash = assertSafeNonNegInt(m.cash + stake - cost, 'strategyNetLossWinCash');
      }
    } else {
      m.losses += 1;
      const loss = Math.min(stake, Math.round(stake * lossRate));
      m.cash = assertSafeNonNegInt(m.cash + stake - loss, 'strategyLossCash');
    }
    this.updateRiskMetrics(m);
  }

  private summarize(name: 'KELLY' | 'AGGRO', cohort: readonly StrategyMember[]): StrategyStats {
    const primary = cohort[0];
    let bankruptCount = 0;
    for (const m of cohort) {
      if (m.bankrupt) bankruptCount += 1;
    }
    const equity = this.getEquity(primary);
    const maxDrawdownPct =
      primary.peakEquity > 0 ? Math.round((primary.maxDrawdownBps / 100) * 100) / 100 : null;

    return {
      name,
      initialCapital: STRATEGY_INITIAL_CAPITAL,
      equity,
      cash: primary.cash,
      frozenCash: primary.frozenCash,
      peakEquity: primary.peakEquity,
      maxDrawdownPct,
      bankrupt: primary.bankrupt,
      bankruptCount,
      cohortSize: cohort.length,
      bankruptcyRatePct: Math.round((bankruptCount / cohort.length) * 1000) / 10,
      raidsTaken: primary.raidsTaken,
      raidsSkipped: primary.raidsSkipped,
      wins: primary.wins,
      losses: primary.losses,
      lastStakeFractionPct: Math.round((primary.lastStakeFractionBps / 100) * 10) / 10,
    };
  }

  getSnapshot(): StrategiesSnapshot {
    return {
      kelly: this.summarize('KELLY', this.kellyCohort),
      aggro: this.summarize('AGGRO', this.aggroCohort),
      history: this.history.slice(),
      lastOpportunityProbPct: this.lastOpportunityProbPct,
      lastKellyEdgePct: this.lastKellyEdgePct,
      lastNetOdds: this.lastNetOdds,
      totalOpportunities: this.totalOpportunities,
    };
  }
}

export class AgentEngine {
  private readonly emaSlow: Record<AssetId, number> = {
    RELIC: ASSET_CONFIGS.RELIC.initialPrice,
    CORE: ASSET_CONFIGS.CORE.initialPrice,
    MEDS: ASSET_CONFIGS.MEDS.initialPrice,
  };
  private readonly emaFast: Record<AssetId, number> = {
    RELIC: ASSET_CONFIGS.RELIC.initialPrice,
    CORE: ASSET_CONFIGS.CORE.initialPrice,
    MEDS: ASSET_CONFIGS.MEDS.initialPrice,
  };

  constructor(
    private readonly ledger: Ledger,
    private readonly books: Record<AssetId, OrderBook>,
  ) {}

  updatePriceIndicators(): void {
    for (const asset of ASSET_IDS) {
      const price = this.books[asset].getLastPrice();
      this.emaFast[asset] = this.emaFast[asset] * 0.8 + price * 0.2;
      this.emaSlow[asset] = this.emaSlow[asset] * 0.94 + price * 0.06;
    }
  }

  stepAgents(
    tick: number,
    rng: SeededRng,
    taxRateBps: number,
    dropMultiplier: number,
    panicLevel: number,
    qeHeat: number,
  ): void {
    // 1. Purge expired orders across all books
    for (const asset of ASSET_IDS) {
      this.books[asset].purgeExpiredOrders(tick);
    }

    // 2. Market Makers quote (skewed down when inventory > targetInv, wider spread under panic)
    this.stepMarketMakers(tick, rng, taxRateBps, panicLevel, qeHeat);

    // 3. Raiders consume market-bought loadout -> raid -> produce loot -> trade
    this.stepRaiders(tick, rng, taxRateBps, dropMultiplier, panicLevel);

    // 4. Scalpers (arbitrage/mean-reversion with strict position cap)
    this.stepScalpers(tick, rng, taxRateBps);

    // 5. Momentum traders (trend-following + panic dumping with strict position cap)
    this.stepMomentum(tick, rng, taxRateBps, panicLevel);
  }

  private stepMarketMakers(
    tick: number,
    rng: SeededRng,
    taxRateBps: number,
    panicLevel: number,
    qeHeat: number,
  ): void {
    for (const asset of ASSET_IDS) {
      const book = this.books[asset];
      const cfg = ASSET_CONFIGS[asset];
      const mms = MM_ACCOUNTS[asset];

      for (let idx = 0; idx < mms.length; idx += 1) {
        // Stagger quote refreshes unless book is empty on either side
        const needsRescue = book.getBestBid() === null || book.getBestAsk() === null;
        if (!needsRescue && (tick + idx) % 2 !== 0) continue;

        const mmId = mms[idx];
        const profile = MM_PROFILES[mmId];

        // Clear own resting orders before posting fresh two-sided ladder (prevents stale quotes & self-trade)
        book.cancelAccountOrders(mmId);

        const acc = this.ledger.getAccount(mmId);
        const lastPrice = book.getLastPrice();
        const ema = this.emaSlow[asset];
        const qeLift = 1 + qeHeat * 0.025;
        const panicDiscount = 1 - panicLevel * 0.025;
        const rawAnchor =
          (lastPrice * 0.72 + ema * 0.22 + cfg.initialPrice * 0.06) * qeLift * panicDiscount;

        // Inventory skew: when inventory > target, shift BOTH bid and ask DOWN
        const inv = acc.inventory[asset];
        const skewRatio = clamp((inv - profile.targetInv) / profile.targetInv, -0.75, 0.75);
        const reservationPrice = rawAnchor * (1 - skewRatio * 0.045);

        const spreadBps = profile.halfSpreadBps + panicLevel * 140 + rng.nextInt(-15, 25);
        const bid1 = clamp(
          Math.floor(reservationPrice * (1 - spreadBps / 10_000)),
          cfg.minPrice,
          cfg.maxPrice - 2,
        );
        const ask1 = clamp(
          Math.ceil(reservationPrice * (1 + spreadBps / 10_000)),
          bid1 + Math.max(2, profile.tickOffset),
          cfg.maxPrice,
        );

        const bid2 = Math.max(cfg.minPrice, bid1 - profile.tickOffset);
        const ask2 = Math.min(cfg.maxPrice, ask1 + profile.tickOffset);

        // Post bid ladder if cash allows
        for (const [bPrice, qty] of [
          [bid1, profile.quoteSize],
          [bid2, profile.quoteSize + 1],
        ] as const) {
          if (this.ledger.canAffordLimitBuy(mmId, bPrice, qty, taxRateBps)) {
            book.submitOrder({
              accountId: mmId,
              side: 'BUY',
              orderType: 'LIMIT',
              price: bPrice,
              qty,
              tick,
              taxRateBps,
              ttlTicks: 18,
              maxOpenOrdersPerAccount: MAX_OPEN_ORDERS_PER_AGENT,
            });
          } else if (this.ledger.canAffordLimitBuy(mmId, bPrice, 1, taxRateBps)) {
            book.submitOrder({
              accountId: mmId,
              side: 'BUY',
              orderType: 'LIMIT',
              price: bPrice,
              qty: 1,
              tick,
              taxRateBps,
              ttlTicks: 18,
              maxOpenOrdersPerAccount: MAX_OPEN_ORDERS_PER_AGENT,
            });
          }
        }

        // Post ask ladder if inventory allows
        for (const [aPrice, qty] of [
          [ask1, profile.quoteSize],
          [ask2, profile.quoteSize + 1],
        ] as const) {
          const freshInv = this.ledger.getAccount(mmId).inventory[asset];
          const sendQty = Math.min(qty, freshInv);
          if (sendQty > 0) {
            book.submitOrder({
              accountId: mmId,
              side: 'SELL',
              orderType: 'LIMIT',
              price: aPrice,
              qty: sendQty,
              tick,
              taxRateBps,
              ttlTicks: 18,
              maxOpenOrdersPerAccount: MAX_OPEN_ORDERS_PER_AGENT,
            });
          }
        }
      }
    }
  }

  private stepRaiders(
    tick: number,
    rng: SeededRng,
    taxRateBps: number,
    dropMultiplier: number,
    panicLevel: number,
  ): void {
    const medsInv = this.ledger.getTotalMarketInventory('MEDS');
    const coreInv = this.ledger.getTotalMarketInventory('CORE');
    const relicInv = this.ledger.getTotalMarketInventory('RELIC');

    for (let i = 0; i < RAIDER_IDS.length; i += 1) {
      if ((tick + i) % 2 !== 0) continue;
      const raiderId = RAIDER_IDS[i];
      const acc = this.ledger.getAccount(raiderId);
      const isApexRaider = i >= 4;

      // Clean stale open orders periodically
      if ((tick + i) % 10 === 0) {
        for (const asset of ASSET_IDS) {
          this.books[asset].cancelAccountOrders(raiderId);
        }
      }

      // 1. Attempt raid if loadout is in inventory (consume cost ONCE before rolling)
      const extractProb = clamp(0.64 - panicLevel * 0.05, 0.25, 0.88);
      if (isApexRaider && acc.inventory.RELIC >= 1 && acc.inventory.MEDS >= 2) {
        this.ledger.consumeInventory(raiderId, 'RELIC', 1);
        this.ledger.consumeInventory(raiderId, 'MEDS', 2);
        if (rng.next() < extractProb && rng.next() < dropMultiplier) {
          if (medsInv < 1200) {
            this.ledger.produceInventory(raiderId, 'MEDS', 5);
            this.ledger.produceInventory(raiderId, 'CORE', 2);
          } else {
            this.ledger.produceInventory(raiderId, 'CORE', 3);
            this.ledger.produceInventory(raiderId, 'MEDS', 3);
            if (rng.next() < 0.35) {
              this.ledger.produceInventory(raiderId, 'RELIC', 1);
            }
          }
        }
      } else if (acc.inventory.MEDS >= 2 && acc.inventory.CORE >= 1) {
        this.ledger.consumeInventory(raiderId, 'MEDS', 2);
        this.ledger.consumeInventory(raiderId, 'CORE', 1);
        if (rng.next() < extractProb && rng.next() < dropMultiplier) {
          // Price/scarcity-guided loot sector choice
          const relicScore =
            this.books.RELIC.getLastPrice() / ASSET_CONFIGS.RELIC.initialPrice +
            (relicInv < 85 ? 0.55 : -0.15);
          const medsScore =
            this.books.MEDS.getLastPrice() / ASSET_CONFIGS.MEDS.initialPrice +
            (medsInv < 1200 ? 0.55 : -0.25);
          const coreScore =
            this.books.CORE.getLastPrice() / ASSET_CONFIGS.CORE.initialPrice +
            (coreInv < 320 ? 0.45 : -0.1);

          if (medsScore >= relicScore && medsScore >= coreScore) {
            this.ledger.produceInventory(raiderId, 'MEDS', 4);
            this.ledger.produceInventory(raiderId, 'CORE', 1);
          } else if (relicScore >= coreScore) {
            this.ledger.produceInventory(raiderId, 'RELIC', 1);
            this.ledger.produceInventory(raiderId, 'MEDS', 2);
          } else {
            this.ledger.produceInventory(raiderId, 'CORE', 2);
            this.ledger.produceInventory(raiderId, 'MEDS', 3);
          }
        }
      } else if (
        (acc.inventory.MEDS < 2 || acc.inventory.CORE < 1) &&
        (this.books.MEDS.getBestAsk() === null || this.books.CORE.getBestAsk() === null)
      ) {
        // Emergency Scav Salvage fallback only when market supplies are dry (0-cost, low yield)
        if (rng.next() < 0.35 * dropMultiplier) {
          this.ledger.produceInventory(raiderId, 'MEDS', 2);
          this.ledger.produceInventory(raiderId, 'CORE', 1);
        }
      }

      // 2. Acquire missing loadout supplies from the market
      const freshAcc = this.ledger.getAccount(raiderId);
      if (freshAcc.inventory.MEDS < 4) {
        this.placeAggressiveOrPassiveOrder(raiderId, 'MEDS', 'BUY', 3, tick, rng, taxRateBps);
      }
      if (freshAcc.inventory.CORE < 2) {
        this.placeAggressiveOrPassiveOrder(raiderId, 'CORE', 'BUY', 2, tick, rng, taxRateBps);
      }
      if (isApexRaider && freshAcc.inventory.RELIC < 1) {
        this.placeAggressiveOrPassiveOrder(raiderId, 'RELIC', 'BUY', 1, tick, rng, taxRateBps);
      }

      // 3. Liquidate excess loot on the order book
      const afterBuy = this.ledger.getAccount(raiderId);
      const relicKeep = isApexRaider ? 1 : 0;
      if (afterBuy.inventory.RELIC > relicKeep) {
        const sellQty = Math.min(2, afterBuy.inventory.RELIC - relicKeep);
        this.placeAggressiveOrPassiveOrder(raiderId, 'RELIC', 'SELL', sellQty, tick, rng, taxRateBps);
      }
      if (afterBuy.inventory.CORE > 4) {
        const sellQty = Math.min(3, afterBuy.inventory.CORE - 4);
        this.placeAggressiveOrPassiveOrder(raiderId, 'CORE', 'SELL', sellQty, tick, rng, taxRateBps);
      }
      if (afterBuy.inventory.MEDS > 12) {
        const sellQty = Math.min(6, afterBuy.inventory.MEDS - 12);
        this.placeAggressiveOrPassiveOrder(raiderId, 'MEDS', 'SELL', sellQty, tick, rng, taxRateBps);
      }
    }
  }

  private stepScalpers(tick: number, rng: SeededRng, taxRateBps: number): void {
    for (let i = 0; i < SCALPER_IDS.length; i += 1) {
      if ((tick + i) % 2 !== 0) continue;
      const id = SCALPER_IDS[i];
      const acc = this.ledger.getAccount(id);

      for (const asset of ASSET_IDS) {
        const book = this.books[asset];
        const cfg = ASSET_CONFIGS[asset];
        const ema = this.emaSlow[asset];
        const bestBid = book.getBestBid();
        const bestAsk = book.getBestAsk();
        const totalPos = acc.inventory[asset] + acc.frozenInventory[asset];
        const maxPos = SCALPER_MAX_POS[asset];

        if (book.getOpenOrderCount(id) >= 2) {
          book.cancelAccountOrders(id);
        }

        const taxMargin = taxRateBps / 10_000;
        if (
          bestAsk !== null &&
          bestAsk < ema * (0.985 - taxMargin * 0.5) &&
          totalPos < maxPos
        ) {
          const qty = asset === 'RELIC' ? 1 : asset === 'CORE' ? 2 : 5;
          const capQty = Math.min(qty, maxPos - totalPos);
          if (capQty > 0 && this.ledger.canAffordLimitBuy(id, bestAsk, capQty, taxRateBps)) {
            book.submitOrder({
              accountId: id,
              side: 'BUY',
              orderType: 'LIMIT',
              price: bestAsk,
              qty: capQty,
              tick,
              taxRateBps,
              ttlTicks: 10,
              maxOpenOrdersPerAccount: MAX_OPEN_ORDERS_PER_AGENT,
            });
          }
        } else if (bestBid !== null && bestBid > ema * 1.015 && acc.inventory[asset] > 0) {
          const qty = Math.min(
            acc.inventory[asset],
            asset === 'RELIC' ? 1 : asset === 'CORE' ? 2 : 5,
          );
          book.submitOrder({
            accountId: id,
            side: 'SELL',
            orderType: 'LIMIT',
            price: bestBid,
            qty,
            tick,
            taxRateBps,
            ttlTicks: 10,
            maxOpenOrdersPerAccount: MAX_OPEN_ORDERS_PER_AGENT,
          });
        } else if (rng.next() < 0.35) {
          // Provide tight passive quote inside or near spread
          const isBuy = totalPos < maxPos * 0.5;
          const qty = asset === 'RELIC' ? 1 : asset === 'CORE' ? 2 : 4;
          if (isBuy && totalPos + qty <= maxPos) {
            const px = clamp(Math.floor(ema * 0.992), cfg.minPrice, cfg.maxPrice);
            if (this.ledger.canAffordLimitBuy(id, px, qty, taxRateBps)) {
              book.submitOrder({
                accountId: id,
                side: 'BUY',
                orderType: 'LIMIT',
                price: px,
                qty,
                tick,
                taxRateBps,
                ttlTicks: 12,
                maxOpenOrdersPerAccount: MAX_OPEN_ORDERS_PER_AGENT,
              });
            }
          } else if (!isBuy && acc.inventory[asset] >= qty) {
            const px = clamp(Math.ceil(ema * 1.008), cfg.minPrice, cfg.maxPrice);
            book.submitOrder({
              accountId: id,
              side: 'SELL',
              orderType: 'LIMIT',
              price: px,
              qty,
              tick,
              taxRateBps,
              ttlTicks: 12,
              maxOpenOrdersPerAccount: MAX_OPEN_ORDERS_PER_AGENT,
            });
          }
        }
      }
    }
  }

  private stepMomentum(
    tick: number,
    rng: SeededRng,
    taxRateBps: number,
    panicLevel: number,
  ): void {
    for (let i = 0; i < MOMENTUM_IDS.length; i += 1) {
      if ((tick + i) % 3 !== 0) continue;
      const id = MOMENTUM_IDS[i];
      const acc = this.ledger.getAccount(id);

      for (const asset of ASSET_IDS) {
        const book = this.books[asset];
        const cfg = ASSET_CONFIGS[asset];
        const fast = this.emaFast[asset];
        const slow = this.emaSlow[asset];
        const totalPos = acc.inventory[asset] + acc.frozenInventory[asset];
        const maxPos = MOMENTUM_MAX_POS[asset];

        if (book.getOpenOrderCount(id) >= 2) {
          book.cancelAccountOrders(id);
        }

        // Panic rumor triggers momentum liquidation
        if (panicLevel > 0 && acc.inventory[asset] > 0 && rng.next() < 0.45 + panicLevel * 0.15) {
          const dumpQty = Math.max(1, Math.floor(acc.inventory[asset] * 0.4));
          const bestBid = book.getBestBid();
          if (bestBid !== null) {
            book.submitOrder({
              accountId: id,
              side: 'SELL',
              orderType: 'MARKET',
              qty: dumpQty,
              tick,
              taxRateBps,
            });
          } else {
            const px = clamp(Math.floor(book.getLastPrice() * 0.94), cfg.minPrice, cfg.maxPrice);
            book.submitOrder({
              accountId: id,
              side: 'SELL',
              orderType: 'LIMIT',
              price: px,
              qty: dumpQty,
              tick,
              taxRateBps,
              ttlTicks: 8,
              maxOpenOrdersPerAccount: MAX_OPEN_ORDERS_PER_AGENT,
            });
          }
          continue;
        }

        const trendRatio = slow > 0 ? (fast - slow) / slow : 0;
        const unitQty = asset === 'RELIC' ? 1 : asset === 'CORE' ? 2 : 5;

        if (trendRatio > 0.012 && totalPos < maxPos) {
          const qty = Math.min(unitQty, maxPos - totalPos);
          const bestAsk = book.getBestAsk();
          if (bestAsk !== null && this.ledger.canAffordLimitBuy(id, bestAsk, qty, taxRateBps)) {
            book.submitOrder({
              accountId: id,
              side: 'BUY',
              orderType: 'MARKET',
              qty,
              tick,
              taxRateBps,
            });
          }
        } else if (trendRatio < -0.012 && acc.inventory[asset] > 0) {
          const qty = Math.min(unitQty, acc.inventory[asset]);
          if (book.getBestBid() !== null) {
            book.submitOrder({
              accountId: id,
              side: 'SELL',
              orderType: 'MARKET',
              qty,
              tick,
              taxRateBps,
            });
          }
        } else if (rng.next() < 0.25) {
          // Light tactical flow to prevent dead-flat tape
          const side = rng.next() < 0.5 ? 'BUY' : 'SELL';
          if (side === 'BUY' && totalPos + unitQty <= maxPos) {
            const px = clamp(
              Math.round(book.getLastPrice() * (1 + rng.nextInt(-5, 12) / 1000)),
              cfg.minPrice,
              cfg.maxPrice,
            );
            if (this.ledger.canAffordLimitBuy(id, px, unitQty, taxRateBps)) {
              book.submitOrder({
                accountId: id,
                side: 'BUY',
                orderType: 'LIMIT',
                price: px,
                qty: unitQty,
                tick,
                taxRateBps,
                ttlTicks: 10,
                maxOpenOrdersPerAccount: MAX_OPEN_ORDERS_PER_AGENT,
              });
            }
          } else if (side === 'SELL' && acc.inventory[asset] >= unitQty) {
            const px = clamp(
              Math.round(book.getLastPrice() * (1 + rng.nextInt(-12, 5) / 1000)),
              cfg.minPrice,
              cfg.maxPrice,
            );
            book.submitOrder({
              accountId: id,
              side: 'SELL',
              orderType: 'LIMIT',
              price: px,
              qty: unitQty,
              tick,
              taxRateBps,
              ttlTicks: 10,
              maxOpenOrdersPerAccount: MAX_OPEN_ORDERS_PER_AGENT,
            });
          }
        }
      }
    }
  }

  private placeAggressiveOrPassiveOrder(
    accountId: string,
    asset: AssetId,
    side: 'BUY' | 'SELL',
    qty: number,
    tick: number,
    rng: SeededRng,
    taxRateBps: number,
  ): void {
    const book = this.books[asset];
    const cfg = ASSET_CONFIGS[asset];
    const acc = this.ledger.getAccount(accountId);
    const takeChance = 0.55;

    if (side === 'BUY') {
      const bestAsk = book.getBestAsk();
      if (bestAsk !== null && rng.next() < takeChance) {
        if (this.ledger.canAffordLimitBuy(accountId, bestAsk, 1, taxRateBps)) {
          book.submitOrder({
            accountId,
            side: 'BUY',
            orderType: 'MARKET',
            qty,
            tick,
            taxRateBps,
          });
          return;
        }
      }
      const ref = bestAsk ?? book.getLastPrice();
      const bidPx = clamp(
        Math.round(ref * (0.99 + rng.nextInt(-10, 8) / 1000)),
        cfg.minPrice,
        cfg.maxPrice,
      );
      if (this.ledger.canAffordLimitBuy(accountId, bidPx, qty, taxRateBps)) {
        book.submitOrder({
          accountId,
          side: 'BUY',
          orderType: 'LIMIT',
          price: bidPx,
          qty,
          tick,
          taxRateBps,
          ttlTicks: 14,
          maxOpenOrdersPerAccount: MAX_OPEN_ORDERS_PER_AGENT,
        });
      }
      return;
    }

    // SELL
    const sellQty = Math.min(qty, acc.inventory[asset]);
    if (sellQty <= 0) return;
    const bestBid = book.getBestBid();
    if (bestBid !== null && rng.next() < takeChance) {
      book.submitOrder({
        accountId,
        side: 'SELL',
        orderType: 'MARKET',
        qty: sellQty,
        tick,
        taxRateBps,
      });
      return;
    }
    const ref = bestBid ?? book.getLastPrice();
    const askPx = clamp(
      Math.round(ref * (1.01 + rng.nextInt(-8, 10) / 1000)),
      cfg.minPrice,
      cfg.maxPrice,
    );
    book.submitOrder({
      accountId,
      side: 'SELL',
      orderType: 'LIMIT',
      price: askPx,
      qty: sellQty,
      tick,
      taxRateBps,
      ttlTicks: 14,
      maxOpenOrdersPerAccount: MAX_OPEN_ORDERS_PER_AGENT,
    });
  }
}
