import { Ledger } from './ledger.ts';
import { OrderBook } from './orderBook.ts';
import {
  ASSET_CONFIGS,
  ASSET_IDS,
  ActiveShockSnapshot,
  AssetId,
  BASE_TAX_RATE_BPS,
  CPI_WINDOW_TICKS,
  EventLevel,
  LeaderboardEntry,
  LiquidityStatus,
  MAX_CANDLES,
  MAX_TAX_RATE_BPS,
  SHOCK_LIMITS,
  ShockType,
  TREASURY_ACCOUNT_ID,
} from './types.ts';

interface InternalShockState {
  stacks: number;
  remainingTicks: number;
}

export type EventEmitFn = (level: EventLevel, category: string, message: string) => void;

const MAX_LIFETIME_QE_MINT = 25_000_000;
const MIN_TREASURY_CASH_RESERVE = 40_000;
const EMPTY_BOOK_SUPPORT_STREAK = 3;

export class MacroEngine {
  private readonly shocks: Record<ShockType, InternalShockState> = {
    QE_MINT: { stacks: 0, remainingTicks: 0 },
    DROP_HALVE: { stacks: 0, remainingTicks: 0 },
    TAX_DOUBLE: { stacks: 0, remainingTicks: 0 },
    PANIC_RUMOR: { stacks: 0, remainingTicks: 0 },
  };

  private grokTaxAdjustmentBps = 0;
  private qeTranches: number[] = [];
  private cpiHistory: { tick: number; cpi: number }[] = [];
  private liquidityStatus: LiquidityStatus = 'HEALTHY';
  private lastExhaustedLogTick = -100;
  private cachedGini: number | null = null;
  private cachedLeaderboard: LeaderboardEntry[] = [];

  constructor(initialMarkPrices: Record<AssetId, number>) {
    this.cpiHistory.push({
      tick: 0,
      cpi: this.computeCpi(initialMarkPrices),
    });
  }

  computeCpi(prices: Record<AssetId, number>): number {
    let total = 0;
    for (const asset of ASSET_IDS) {
      total += ASSET_CONFIGS[asset].cpiWeight * prices[asset];
    }
    return total;
  }

  getTaxRateBps(): number {
    const base = Math.max(50, BASE_TAX_RATE_BPS + this.grokTaxAdjustmentBps);
    const mult = 2 ** this.shocks.TAX_DOUBLE.stacks;
    return Math.min(MAX_TAX_RATE_BPS, base * mult);
  }

  getDropRateMultiplier(): number {
    return Math.pow(0.5, this.shocks.DROP_HALVE.stacks);
  }

  getEffectiveDropRatePct(): number {
    return Math.round(this.getDropRateMultiplier() * 1000) / 10;
  }

  getPanicLevel(): number {
    return this.shocks.PANIC_RUMOR.stacks;
  }

  getQeHeat(): number {
    return this.shocks.QE_MINT.stacks;
  }

  adjustTaxBps(deltaBps: number, emit: EventEmitFn): number {
    const clampedDelta = Math.max(-200, Math.min(200, Math.trunc(deltaBps)));
    const nextAdj = Math.max(-150, Math.min(600, this.grokTaxAdjustmentBps + clampedDelta));
    this.grokTaxAdjustmentBps = nextAdj;
    const rate = this.getTaxRateBps();
    emit(
      'POLICY',
      'TAX_POLICY',
      `Policy adjusted base trade tax offset by ${clampedDelta >= 0 ? '+' : ''}${clampedDelta} bps (effective ${(rate / 100).toFixed(2)}%).`,
    );
    return rate;
  }

  triggerShock(
    shock: ShockType,
    source: 'USER' | 'GROK' | 'SYSTEM',
    ledger: Ledger,
    recipientIds: readonly string[],
    emit: EventEmitFn,
    delta: 1 | -1 = 1,
    liquidityPoolIds: readonly string[] = [],
  ): boolean {
    const state = this.shocks[shock];
    const limit = SHOCK_LIMITS[shock];

    if (delta === -1) {
      if (state.stacks <= 0) {
        return false;
      }
      const prevStacks = state.stacks;
      state.stacks -= 1;
      state.remainingTicks = state.stacks > 0 ? state.remainingTicks : 0;

      if (shock === 'QE_MINT') {
        const defaultTranche = Math.floor(ledger.getInitialTotalCash() * 0.1);
        const targetBurn = this.qeTranches.length > 0 ? this.qeTranches.pop()! : defaultTranche;
        const maxBurnable = Math.min(targetBurn, ledger.getNetMintedCash());

        let burnedTotal = 0;
        if (maxBurnable > 0) {
          // Withdraw ~30% target from Treasury and ~70% across MM liquidity pool, falling back to remaining cash in pool/Treasury
          const treasuryTarget = Math.floor(maxBurnable * 0.3);
          burnedTotal += ledger.burnCash(TREASURY_ACCOUNT_ID, treasuryTarget);

          const poolIds = liquidityPoolIds.filter((id) => ledger.hasAccount(id));
          if (poolIds.length > 0 && burnedTotal < maxBurnable) {
            let remaining = maxBurnable - burnedTotal;
            const perMm = Math.floor(remaining / poolIds.length);
            for (const mmId of poolIds) {
              if (remaining <= 0) break;
              const take = Math.min(remaining, Math.max(perMm, 0));
              const burned = ledger.burnCash(mmId, take);
              burnedTotal += burned;
              remaining -= burned;
            }
            // Second pass over pool + Treasury if any account was short on cash
            if (remaining > 0) {
              for (const mmId of poolIds) {
                if (remaining <= 0) break;
                const burned = ledger.burnCash(mmId, remaining);
                burnedTotal += burned;
                remaining -= burned;
              }
            }
          }
          if (burnedTotal < maxBurnable) {
            burnedTotal += ledger.burnCash(TREASURY_ACCOUNT_ID, maxBurnable - burnedTotal);
          }
        }

        emit(
          'SHOCK',
          shock,
          `[${source}] QT Liquidity Contraction (${prevStacks} -> ${state.stacks}/${limit.maxStacks}): -${burnedTotal.toLocaleString()} CR withdrawn.`,
        );
        return true;
      }

      if (shock === 'DROP_HALVE') {
        emit(
          'SHOCK',
          shock,
          `[${source}] ${limit.label} eased (${prevStacks} -> ${state.stacks}/${limit.maxStacks}): effective loot yield ${this.getEffectiveDropRatePct()}%.`,
        );
        return true;
      }

      if (shock === 'TAX_DOUBLE') {
        emit(
          'SHOCK',
          shock,
          `[${source}] ${limit.label} eased (${prevStacks} -> ${state.stacks}/${limit.maxStacks}): trade tax now ${(this.getTaxRateBps() / 100).toFixed(2)}% (existing open orders keep locked rates).`,
        );
        return true;
      }

      emit(
        'SHOCK',
        shock,
        `[${source}] ${limit.label} eased (${prevStacks} -> ${state.stacks}/${limit.maxStacks}): panic pressure level ${state.stacks}.`,
      );
      return true;
    }

    // Upgrade (delta === 1)
    const atCap = state.stacks >= limit.maxStacks;

    if (!atCap) {
      state.stacks += 1;
    }
    state.remainingTicks = limit.durationTicks;

    if (shock === 'QE_MINT') {
      const remainingMintHeadroom = Math.max(0, MAX_LIFETIME_QE_MINT - ledger.getNetMintedCash());
      if (atCap || remainingMintHeadroom <= 0) {
        emit(
          'SHOCK',
          shock,
          `[${source}] ${limit.label} stack ceiling (${state.stacks}/${limit.maxStacks}) reached; duration refreshed.`,
        );
        return true;
      }
      const rawInjection = Math.floor(ledger.getInitialTotalCash() * 0.1);
      const injection = Math.min(rawInjection, remainingMintHeadroom);
      if (injection > 0 && recipientIds.length > 0) {
        const treasuryShare = Math.floor(injection * 0.25);
        const traderPool = injection - treasuryShare;
        const perAccount = Math.floor(traderPool / recipientIds.length);
        const remainder = traderPool - perAccount * recipientIds.length;
        ledger.mintCash(TREASURY_ACCOUNT_ID, treasuryShare + remainder);
        for (const id of recipientIds) {
          if (perAccount > 0) ledger.mintCash(id, perAccount);
        }
        this.qeTranches.push(injection);
        emit(
          'SHOCK',
          shock,
          `[${source}] ${limit.label} (${state.stacks}/${limit.maxStacks}): +${injection.toLocaleString()} CR minted.`,
        );
      }
      return true;
    }

    if (shock === 'DROP_HALVE') {
      emit(
        'SHOCK',
        shock,
        `[${source}] ${limit.label} (${state.stacks}/${limit.maxStacks}): effective loot yield ${this.getEffectiveDropRatePct()}%.`,
      );
      return true;
    }

    if (shock === 'TAX_DOUBLE') {
      emit(
        'SHOCK',
        shock,
        `[${source}] ${limit.label} (${state.stacks}/${limit.maxStacks}): trade tax now ${(this.getTaxRateBps() / 100).toFixed(2)}% (existing open orders keep locked rates).`,
      );
      return true;
    }

    emit(
      'SHOCK',
      shock,
      `[${source}] ${limit.label} (${state.stacks}/${limit.maxStacks}): panic pressure level ${state.stacks}.`,
    );
    return true;
  }

  decayShocks(emit: EventEmitFn): void {
    (Object.keys(this.shocks) as ShockType[]).forEach((key) => {
      const state = this.shocks[key];
      if (state.stacks <= 0) return;
      state.remainingTicks -= 1;
      if (state.remainingTicks <= 0) {
        state.stacks -= 1;
        state.remainingTicks = state.stacks > 0 ? SHOCK_LIMITS[key].durationTicks : 0;
        if (state.stacks === 0) {
          emit('INFO', 'SHOCK_EXPIRED', `${SHOCK_LIMITS[key].label} subsided.`);
        }
      }
    });
  }

  recycleTaxes(ledger: Ledger, raiderIds: readonly string[], emit: EventEmitFn): number {
    if (raiderIds.length === 0) return 0;
    const treasury = ledger.getTreasury();
    const surplus = treasury.cash - MIN_TREASURY_CASH_RESERVE;
    if (surplus <= 0) return 0;

    const distributeTarget = Math.floor(surplus * 0.45);
    const perRaider = Math.floor(distributeTarget / raiderIds.length);
    if (perRaider < 50) return 0;

    let totalRecycled = 0;
    for (const id of raiderIds) {
      if (ledger.transferCash(TREASURY_ACCOUNT_ID, id, perRaider, true)) {
        totalRecycled += perRaider;
      }
    }
    if (totalRecycled > 0) {
      emit(
        'POLICY',
        'TAX_RECYCLE',
        `Treasury recycled ${totalRecycled.toLocaleString()} CR tax surplus (${perRaider} CR/raider).`,
      );
    }
    return totalRecycled;
  }

  provideLiquiditySupport(
    tick: number,
    ledger: Ledger,
    books: Record<AssetId, OrderBook>,
    mmByAsset: Record<AssetId, readonly string[]>,
    emit: EventEmitFn,
  ): void {
    let anyDepleted = false;
    let anySupported = false;

    for (const asset of ASSET_IDS) {
      const book = books[asset];
      const streak = book.getEmptyBookStreak();
      if (streak < EMPTY_BOOK_SUPPORT_STREAK) {
        if (book.isLiquidityDepleted()) {
          book.setLiquidityDepleted(false);
        }
        continue;
      }

      const bestBid = book.getBestBid();
      const bestAsk = book.getBestAsk();
      const refPrice = book.getLastPrice();
      const mms = mmByAsset[asset];
      const treasury = ledger.getTreasury();
      let assetDepleted = false;

      if (bestBid === null) {
        const cashNeed = Math.max(refPrice * 6, 3000);
        const targetMm = mms.reduce((best, id) =>
          ledger.getAccount(id).cash < ledger.getAccount(best).cash ? id : best,
        );
        const mmCash = ledger.getAccount(targetMm).cash;
        if (mmCash < cashNeed) {
          const injectCash = Math.min(treasury.cash, Math.max(refPrice * 12, 8000));
          if (injectCash >= refPrice * 2) {
            ledger.transferCash(TREASURY_ACCOUNT_ID, targetMm, injectCash, false);
            anySupported = true;
            emit(
              'WARN',
              'LIQUIDITY_SUPPORT',
              `Empty bid book on ${asset} (${streak}t): Treasury supplied ${injectCash.toLocaleString()} CR to ${targetMm}.`,
            );
          } else {
            assetDepleted = true;
          }
        }
      }

      if (bestAsk === null) {
        const targetMm = mms.reduce((best, id) =>
          ledger.getAccount(id).inventory[asset] < ledger.getAccount(best).inventory[asset]
            ? id
            : best,
        );
        const mmInv = ledger.getAccount(targetMm).inventory[asset];
        const minUnit = asset === 'RELIC' ? 2 : asset === 'CORE' ? 4 : 10;
        if (mmInv < minUnit) {
          const grantQty = Math.min(treasury.inventory[asset], minUnit * 3);
          if (grantQty > 0) {
            ledger.transferInventory(TREASURY_ACCOUNT_ID, targetMm, asset, grantQty);
            anySupported = true;
            emit(
              'WARN',
              'LIQUIDITY_SUPPORT',
              `Empty ask book on ${asset} (${streak}t): Treasury released ${grantQty} ${asset} reserve to ${targetMm}.`,
            );
          } else {
            assetDepleted = true;
          }
        }
      }

      book.setLiquidityDepleted(assetDepleted);
      if (assetDepleted) {
        anyDepleted = true;
      }
    }

    if (anyDepleted) {
      this.liquidityStatus = 'EXHAUSTED';
      if (tick - this.lastExhaustedLogTick >= 30) {
        this.lastExhaustedLogTick = tick;
        emit(
          'WARN',
          'LIQUIDITY_EXHAUSTED',
          'Treasury reserve exhausted on illiquid book; market running without backstop.',
        );
      }
    } else if (anySupported) {
      this.liquidityStatus = 'SUPPORTED';
    } else {
      const stressed = ASSET_IDS.some((a) => books[a].getEmptyBookStreak() > 0);
      this.liquidityStatus = stressed ? 'STRESSED' : 'HEALTHY';
    }
  }

  recordTickPrices(tick: number, prices: Record<AssetId, number>): void {
    const cpi = this.computeCpi(prices);
    const last = this.cpiHistory[this.cpiHistory.length - 1];
    if (last && last.tick === tick) {
      last.cpi = cpi;
    } else {
      this.cpiHistory.push({ tick, cpi });
      if (this.cpiHistory.length > MAX_CANDLES) {
        this.cpiHistory = this.cpiHistory.slice(-MAX_CANDLES);
      }
    }
  }

  getInflationRatePct(currentTick: number): number | null {
    if (currentTick < CPI_WINDOW_TICKS || this.cpiHistory.length === 0) {
      return null;
    }
    const currentEntry = this.cpiHistory[this.cpiHistory.length - 1];
    const targetTick = currentTick - CPI_WINDOW_TICKS;
    const pastEntry = this.cpiHistory.find((e) => e.tick === targetTick);
    if (!pastEntry || pastEntry.cpi <= 0) {
      return null;
    }
    const pct = ((currentEntry.cpi - pastEntry.cpi) / pastEntry.cpi) * 100;
    return Number.isFinite(pct) ? Math.round(pct * 100) / 100 : null;
  }

  recomputeSlowMetrics(ledger: Ledger, markPrices: Record<AssetId, number>): void {
    const equities: number[] = [];
    const board: LeaderboardEntry[] = [];

    for (const acc of ledger.getAllAccounts()) {
      if (acc.id === TREASURY_ACCOUNT_ID) continue;
      const eq = ledger.getAccountEquity(acc.id, markPrices);
      equities.push(eq);
      board.push({
        accountId: acc.id,
        role: acc.role,
        equity: eq,
        cash: acc.cash + acc.frozenCash,
      });
    }

    board.sort((a, b) => (b.equity !== a.equity ? b.equity - a.equity : a.accountId.localeCompare(b.accountId)));
    this.cachedLeaderboard = board.slice(0, 8);

    equities.sort((a, b) => a - b);
    const n = equities.length;
    const total = equities.reduce((sum, val) => sum + val, 0);
    if (n === 0 || total <= 0) {
      this.cachedGini = null;
      return;
    }
    let weightedSum = 0;
    for (let i = 0; i < n; i += 1) {
      weightedSum += (i + 1) * equities[i];
    }
    const gini = (2 * weightedSum) / (n * total) - (n + 1) / n;
    if (!Number.isFinite(gini)) {
      this.cachedGini = null;
    } else {
      const clamped = Math.max(0, Math.min(1, gini));
      this.cachedGini = Math.round(clamped * 1000) / 1000;
    }
  }

  getCachedGini(): number | null {
    return this.cachedGini;
  }

  getCachedLeaderboard(): readonly LeaderboardEntry[] {
    return this.cachedLeaderboard;
  }

  getLiquidityStatus(): LiquidityStatus {
    return this.liquidityStatus;
  }

  getShockSnapshots(): Record<ShockType, ActiveShockSnapshot> {
    return {
      QE_MINT: {
        type: 'QE_MINT',
        label: SHOCK_LIMITS.QE_MINT.label,
        stacks: this.shocks.QE_MINT.stacks,
        maxStacks: SHOCK_LIMITS.QE_MINT.maxStacks,
        remainingTicks: this.shocks.QE_MINT.remainingTicks,
      },
      DROP_HALVE: {
        type: 'DROP_HALVE',
        label: SHOCK_LIMITS.DROP_HALVE.label,
        stacks: this.shocks.DROP_HALVE.stacks,
        maxStacks: SHOCK_LIMITS.DROP_HALVE.maxStacks,
        remainingTicks: this.shocks.DROP_HALVE.remainingTicks,
      },
      TAX_DOUBLE: {
        type: 'TAX_DOUBLE',
        label: SHOCK_LIMITS.TAX_DOUBLE.label,
        stacks: this.shocks.TAX_DOUBLE.stacks,
        maxStacks: SHOCK_LIMITS.TAX_DOUBLE.maxStacks,
        remainingTicks: this.shocks.TAX_DOUBLE.remainingTicks,
      },
      PANIC_RUMOR: {
        type: 'PANIC_RUMOR',
        label: SHOCK_LIMITS.PANIC_RUMOR.label,
        stacks: this.shocks.PANIC_RUMOR.stacks,
        maxStacks: SHOCK_LIMITS.PANIC_RUMOR.maxStacks,
        remainingTicks: this.shocks.PANIC_RUMOR.remainingTicks,
      },
    };
  }
}
