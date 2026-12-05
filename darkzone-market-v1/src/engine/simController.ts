import {
  AgentEngine,
  MM_ACCOUNTS,
  RAIDER_IDS,
  StrategyBenchmark,
  initializeEconomyAccounts,
} from './agents.ts';
import { FetchLike, GrokPolicyAgent } from './grokPolicyAgent.ts';
import { ConservationReport, Ledger } from './ledger.ts';
import { MacroEngine } from './macro.ts';
import { OrderBook, OrderIdCounter } from './orderBook.ts';
import {
  ASSET_CONFIGS,
  ASSET_IDS,
  AssetId,
  AssetMarketSnapshot,
  CancelReceipt,
  EventLevel,
  EventLogItem,
  MAX_EVENTS,
  MacroSnapshot,
  OrderReceipt,
  PLAYER_ACCOUNT_ID,
  PlayerOrderSummary,
  PlayerSnapshot,
  SeededRng,
  SimCommand,
  SimMetaSnapshot,
  SimSnapshot,
  SimSpeed,
  TAX_RECYCLE_INTERVAL,
  TREASURY_ACCOUNT_ID,
} from './types.ts';

interface GlobalIntervalEnv {
  setInterval: (cb: () => void, ms: number) => unknown;
  clearInterval: (handle: unknown) => void;
}

export interface SimControllerOptions {
  seed?: number;
  autoStart?: boolean;
  speed?: SimSpeed;
  grokFetcher?: FetchLike;
}

const DEFAULT_SEED = 20261205;
const CLOCK_INTERVAL_MS = 100;
const MAX_CATCHUP_INTERVALS = 3;
const SLOW_METRICS_INTERVAL_MS = 1000;

export class SimController {
  private runId = 1;
  private version = 0;
  private tick = 0;
  private seed: number;
  private running = false;
  private speed: SimSpeed = 1;
  private selectedAsset: AssetId = 'RELIC';

  private rng!: SeededRng;
  private ledger!: Ledger;
  private books!: Record<AssetId, OrderBook>;
  private macro!: MacroEngine;
  private agents!: AgentEngine;
  private strategies!: StrategyBenchmark;
  private readonly grokAgent: GrokPolicyAgent;

  private qeRecipients: string[] = [];
  private playerInitialEquity = 0;
  private lastPlayerReceipt: OrderReceipt | null = null;

  private nextOrderIdVal = 1;
  private nextSeqVal = 1;
  private nextTradeIdVal = 1;
  private nextEventIdVal = 1;

  private events: EventLogItem[] = [];
  private eventsDirty = true;
  private commandQueue: SimCommand[] = [];

  private timerHandle: unknown | null = null;
  private lastBeatMs = 0;
  private lastSlowMetricsMs = 0;

  private readonly listeners = new Set<() => void>();
  private snapshot!: SimSnapshot;

  constructor(options: SimControllerOptions = {}) {
    this.seed = options.seed ?? DEFAULT_SEED;
    this.speed = options.speed ?? 1;
    this.grokAgent = new GrokPolicyAgent(options.grokFetcher);
    this.initSimulationState(this.seed);
    if (options.autoStart) {
      this.start();
    }
  }

  private initSimulationState(seed: number): void {
    this.seed = seed >>> 0 || DEFAULT_SEED;
    this.tick = 0;
    this.version = 0;
    this.nextOrderIdVal = 1;
    this.nextSeqVal = 1;
    this.nextTradeIdVal = 1;
    this.nextEventIdVal = 1;
    this.events = [];
    this.eventsDirty = true;
    this.commandQueue = [];
    this.lastPlayerReceipt = null;
    this.lastSlowMetricsMs = Date.now();

    this.rng = new SeededRng(this.seed);
    this.ledger = new Ledger(220_000, { RELIC: 30, CORE: 120, MEDS: 500 });
    const { qeRecipients, playerInitialEquity } = initializeEconomyAccounts(this.ledger);
    this.qeRecipients = qeRecipients;
    this.playerInitialEquity = playerInitialEquity;

    const idCounter: OrderIdCounter = {
      nextOrderId: () => this.nextOrderIdVal++,
      nextSeq: () => this.nextSeqVal++,
      nextTradeId: () => this.nextTradeIdVal++,
    };

    this.books = {
      RELIC: new OrderBook('RELIC', this.ledger, idCounter),
      CORE: new OrderBook('CORE', this.ledger, idCounter),
      MEDS: new OrderBook('MEDS', this.ledger, idCounter),
    };

    const initialMarkPrices: Record<AssetId, number> = {
      RELIC: ASSET_CONFIGS.RELIC.initialPrice,
      CORE: ASSET_CONFIGS.CORE.initialPrice,
      MEDS: ASSET_CONFIGS.MEDS.initialPrice,
    };

    this.macro = new MacroEngine(initialMarkPrices);
    this.agents = new AgentEngine(this.ledger, this.books);
    this.strategies = new StrategyBenchmark();
    this.grokAgent.resetRunState(this.runId);

    // Seed initial MM resting depth at tick 0 so book is immediately interactive
    this.seedInitialBookDepth();
    this.macro.recomputeSlowMetrics(this.ledger, this.getMarkPrices());
    this.emitEvent('INFO', 'SYSTEM', `Simulation run #${this.runId} initialized (seed=${this.seed}).`);

    this.snapshot = this.buildFullSnapshot();
  }

  private seedInitialBookDepth(): void {
    const taxRateBps = this.macro.getTaxRateBps();
    for (const asset of ASSET_IDS) {
      const cfg = ASSET_CONFIGS[asset];
      const mms = MM_ACCOUNTS[asset];
      const base = cfg.initialPrice;
      const step = asset === 'RELIC' ? 15 : asset === 'CORE' ? 4 : 1;

      mms.forEach((mmId, idx) => {
        const qty = asset === 'RELIC' ? 2 : asset === 'CORE' ? 4 : 12;
        for (let level = 1; level <= 2; level += 1) {
          const offset = (idx + level) * step;
          const bidPx = Math.max(cfg.minPrice, base - offset);
          const askPx = Math.min(cfg.maxPrice, base + offset);
          if (this.ledger.canAffordLimitBuy(mmId, bidPx, qty, taxRateBps)) {
            this.books[asset].submitOrder({
              accountId: mmId,
              side: 'BUY',
              orderType: 'LIMIT',
              price: bidPx,
              qty,
              tick: 0,
              taxRateBps,
              ttlTicks: 24,
            });
          }
          if (this.ledger.getAccount(mmId).inventory[asset] >= qty) {
            this.books[asset].submitOrder({
              accountId: mmId,
              side: 'SELL',
              orderType: 'LIMIT',
              price: askPx,
              qty,
              tick: 0,
              taxRateBps,
              ttlTicks: 24,
            });
          }
        }
      });
    }
  }

  private emitEvent = (level: EventLevel, category: string, message: string): void => {
    this.events.push({
      id: this.nextEventIdVal++,
      tick: this.tick,
      level,
      category,
      message,
    });
    if (this.events.length > MAX_EVENTS) {
      this.events = this.events.slice(-MAX_EVENTS);
    }
    this.eventsDirty = true;
  };

  private getMarkPrices(): Record<AssetId, number> {
    return {
      RELIC: this.books.RELIC.getLastPrice(),
      CORE: this.books.CORE.getLastPrice(),
      MEDS: this.books.MEDS.getLastPrice(),
    };
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  getSnapshot = (): SimSnapshot => {
    return this.snapshot;
  };

  getRunId(): number {
    return this.runId;
  }

  getActiveTimerCount(): number {
    return this.timerHandle !== null ? 1 : 0;
  }

  getSubscriberCount(): number {
    return this.listeners.size;
  }

  verifyConservation(): ConservationReport {
    return this.ledger.verifyConservation();
  }

  start(): void {
    if (this.running) return;
    this.running = true;
    this.lastBeatMs = Date.now();
    if (this.timerHandle === null) {
      const env = globalThis as unknown as GlobalIntervalEnv;
      this.timerHandle = env.setInterval(this.onClockBeat, CLOCK_INTERVAL_MS);
    }
    this.publishPatch({ meta: this.buildMetaSnapshot() });
  }

  stop(): void {
    const wasRunning = this.running;
    this.running = false;
    if (this.timerHandle !== null) {
      const env = globalThis as unknown as GlobalIntervalEnv;
      env.clearInterval(this.timerHandle);
      this.timerHandle = null;
    }
    if (wasRunning) {
      this.publishPatch({ meta: this.buildMetaSnapshot() });
    }
  }

  setSpeed(speed: SimSpeed): void {
    if (this.speed === speed) return;
    this.speed = speed;
    this.publishPatch({ meta: this.buildMetaSnapshot() });
  }

  reset(newSeed?: number): void {
    const wasRunning = this.running;
    this.stop();
    this.runId += 1;
    this.initSimulationState(newSeed ?? this.seed);
    this.notifyListeners();
    if (wasRunning) {
      this.start();
    }
  }

  destroy(): void {
    this.stop();
    this.listeners.clear();
  }

  setGrokEnabled(enabled: boolean): void {
    this.grokAgent.setEnabled(enabled);
    this.emitEvent('POLICY', 'AI_GOVERNOR', `AI Policy Governor ${enabled ? 'enabled' : 'disabled'}.`);
    this.publishPatch({
      grok: this.grokAgent.getSnapshot(),
      events: this.consumeEventsSlice(),
    });
  }

  setGrokConfig(config: { apiKey?: string; baseUrl?: string; model?: string }): void {
    this.grokAgent.setConfig(config);
    this.publishPatch({
      grok: this.grokAgent.getSnapshot(),
    });
  }

  /**
   * Dispatch a command immediately (if paused, player commands & shocks apply immediately;
   * if running, queued for deterministic execution at the start of the next tick or applied cleanly).
   */
  dispatchCommand(command: SimCommand): OrderReceipt | CancelReceipt | null {
    if (command.type === 'SELECT_ASSET') {
      if (this.selectedAsset !== command.asset) {
        this.selectedAsset = command.asset;
        this.publishPatch({ meta: this.buildMetaSnapshot() });
      }
      return null;
    }

    if (!this.running) {
      const result = this.executeSingleCommand(command);
      if (command.type === 'PLACE_ORDER' || command.type === 'CANCEL_ORDER') {
        this.books[command.asset].syncPausedCurrentTickCandle(this.tick);
      }
      this.macro.recordTickPrices(this.tick, this.getMarkPrices());
      this.macro.recomputeSlowMetrics(this.ledger, this.getMarkPrices());
      this.publishPatch({
        meta: this.buildMetaSnapshot(),
        assets: this.buildAssetsSnapshot(),
        macro: this.buildMacroSnapshot(),
        player: this.buildPlayerSnapshot(),
        events: this.consumeEventsSlice(),
      });
      return result;
    }

    // Running: execute order/cancel immediately for crisp UX receipt, or queue shock/policy commands
    if (command.type === 'PLACE_ORDER' || command.type === 'CANCEL_ORDER') {
      const result = this.executeSingleCommand(command);
      this.publishPatch({
        meta: this.buildMetaSnapshot(),
        assets: this.buildAssetsSnapshot(),
        macro: this.buildMacroSnapshot(),
        player: this.buildPlayerSnapshot(),
        events: this.consumeEventsSlice(),
      });
      return result;
    }

    this.commandQueue.push(command);
    return null;
  }

  /** Deterministic synchronous N-tick stepper for testing and batch simulation */
  stepTicks(count: number, nowMs = Date.now()): void {
    if (!Number.isSafeInteger(count) || count < 0) {
      throw new Error(`Invalid stepTicks count: ${count}`);
    }
    if (count === 0) return;

    let grokMutated = false;
    for (let i = 0; i < count; i += 1) {
      const didGrokChange = this.executeSingleTick(nowMs, i === count - 1);
      if (didGrokChange) grokMutated = true;
    }

    // Recompute slow metrics at least every 10 ticks in deterministic headless stepping
    if (this.tick % 10 === 0 || nowMs - this.lastSlowMetricsMs >= SLOW_METRICS_INTERVAL_MS) {
      this.macro.recomputeSlowMetrics(this.ledger, this.getMarkPrices());
      this.lastSlowMetricsMs = nowMs;
    }

    this.publishPatch({
      meta: this.buildMetaSnapshot(),
      assets: this.buildAssetsSnapshot(),
      macro: this.buildMacroSnapshot(),
      strategies: this.strategies.getSnapshot(),
      player: this.buildPlayerSnapshot(),
      events: this.consumeEventsSlice(),
      grok: grokMutated ? this.grokAgent.getSnapshot() : this.snapshot.grok,
    });
  }

  private onClockBeat = (): void => {
    if (!this.running) return;
    const now = Date.now();
    const elapsed = Math.max(CLOCK_INTERVAL_MS, now - this.lastBeatMs);
    this.lastBeatMs = now;

    // Limit background-tab catchup to avoid CPU spiral
    const intervals = Math.min(MAX_CATCHUP_INTERVALS, Math.max(1, Math.floor(elapsed / CLOCK_INTERVAL_MS)));
    const ticksToRun = intervals * this.speed;

    let grokMutated = false;
    for (let i = 0; i < ticksToRun; i += 1) {
      const didGrokChange = this.executeSingleTick(now, i === ticksToRun - 1);
      if (didGrokChange) grokMutated = true;
    }

    if (now - this.lastSlowMetricsMs >= SLOW_METRICS_INTERVAL_MS) {
      this.macro.recomputeSlowMetrics(this.ledger, this.getMarkPrices());
      this.lastSlowMetricsMs = now;
    }

    this.publishPatch({
      meta: this.buildMetaSnapshot(),
      assets: this.buildAssetsSnapshot(),
      macro: this.buildMacroSnapshot(),
      strategies: this.strategies.getSnapshot(),
      player: this.buildPlayerSnapshot(),
      events: this.consumeEventsSlice(),
      grok: grokMutated ? this.grokAgent.getSnapshot() : this.snapshot.grok,
    });
  };

  private executeSingleTick(nowMs: number, allowGrokCheck: boolean): boolean {
    this.tick += 1;

    // 1. Process queued commands & shocks
    if (this.commandQueue.length > 0) {
      const batch = this.commandQueue.splice(0, this.commandQueue.length);
      for (const cmd of batch) {
        this.executeSingleCommand(cmd);
      }
    }

    // 2. Agent decisions & matching settlement
    const taxRateBps = this.macro.getTaxRateBps();
    const dropMultiplier = this.macro.getDropRateMultiplier();
    const panicLevel = this.macro.getPanicLevel();
    const qeHeat = this.macro.getQeHeat();

    this.agents.stepAgents(this.tick, this.rng, taxRateBps, dropMultiplier, panicLevel, qeHeat);

    // 3. Finalize candles & update indicators
    for (const asset of ASSET_IDS) {
      this.books[asset].finalizeTick(this.tick);
    }
    this.agents.updatePriceIndicators();

    // 4. Strategy benchmark step (Kelly vs Aggressive)
    this.strategies.step(this.tick, this.rng, taxRateBps, dropMultiplier, panicLevel);

    // 5. Macro shock decay, periodic tax recycling, treasury liquidity backstop & CPI history
    this.macro.decayShocks(this.emitEvent);
    if (this.tick % TAX_RECYCLE_INTERVAL === 0) {
      this.macro.recycleTaxes(this.ledger, RAIDER_IDS, this.emitEvent);
    }
    this.macro.provideLiquiditySupport(
      this.tick,
      this.ledger,
      this.books,
      MM_ACCOUNTS,
      this.emitEvent,
    );
    this.macro.recordTickPrices(this.tick, this.getMarkPrices());

    // 6. Optional Grok / local policy check (rate-limited, non-blocking)
    let grokChanged = false;
    if (allowGrokCheck) {
      const tempSnap = this.buildInterimSnapshotForPolicy();
      const policyRes = this.grokAgent.maybeStepPolicy(
        tempSnap,
        nowMs,
        (capturedRunId, cmd, logMsg) => {
          // Discard late async response if simulation was reset!
          if (capturedRunId !== this.runId) return;
          if (logMsg) {
            this.emitEvent('POLICY', 'GROK_POLICY', logMsg);
          }
          if (cmd) {
            this.commandQueue.push(cmd);
          }
          this.publishPatch({
            grok: this.grokAgent.getSnapshot(),
            events: this.consumeEventsSlice(),
          });
        },
      );
      if (policyRes.command) {
        this.executeSingleCommand(policyRes.command);
      }
      grokChanged = policyRes.changed;
    }

    return grokChanged;
  }

  private executeSingleCommand(cmd: SimCommand): OrderReceipt | CancelReceipt | null {
    switch (cmd.type) {
      case 'SELECT_ASSET': {
        this.selectedAsset = cmd.asset;
        return null;
      }
      case 'PLACE_ORDER': {
        const accountId = cmd.accountId ?? PLAYER_ACCOUNT_ID;
        const { receipt, trades } = this.books[cmd.asset].submitOrder({
          accountId,
          side: cmd.side,
          orderType: cmd.orderType,
          price: cmd.price,
          qty: cmd.qty,
          tick: this.tick,
          taxRateBps: this.macro.getTaxRateBps(),
          ttlTicks: accountId === PLAYER_ACCOUNT_ID ? null : 40,
        });
        if (accountId === PLAYER_ACCOUNT_ID) {
          this.lastPlayerReceipt = receipt;
          const level: EventLevel = receipt.ok ? 'TRADE' : 'WARN';
          this.emitEvent(
            level,
            'PLAYER_ORDER',
            `${cmd.side} ${cmd.orderType} ${cmd.qty} ${cmd.asset}${cmd.price ? ` @ ${cmd.price}` : ''} -> ${receipt.message}`,
          );
        }
        if (trades.length > 0 && accountId === PLAYER_ACCOUNT_ID) {
          // Recorded via order log above
        }
        return receipt;
      }
      case 'CANCEL_ORDER': {
        const accountId = cmd.accountId ?? PLAYER_ACCOUNT_ID;
        const receipt = this.books[cmd.asset].cancelOrder(cmd.orderId, accountId);
        if (accountId === PLAYER_ACCOUNT_ID) {
          this.emitEvent(
            receipt.ok ? 'INFO' : 'WARN',
            'CANCEL_ORDER',
            receipt.message,
          );
        }
        return receipt;
      }
      case 'TRIGGER_SHOCK': {
        const liquidityPoolIds = [
          ...MM_ACCOUNTS.RELIC,
          ...MM_ACCOUNTS.CORE,
          ...MM_ACCOUNTS.MEDS,
        ];
        this.macro.triggerShock(
          cmd.shock,
          cmd.source ?? 'USER',
          this.ledger,
          this.qeRecipients,
          this.emitEvent,
          cmd.delta ?? 1,
          liquidityPoolIds,
        );
        return null;
      }
      case 'ADJUST_TAX_BPS': {
        this.macro.adjustTaxBps(cmd.deltaBps, this.emitEvent);
        return null;
      }
      case 'RECYCLE_TAX': {
        this.macro.recycleTaxes(this.ledger, RAIDER_IDS, this.emitEvent);
        return null;
      }
      case 'TREASURY_SUPPORT': {
        const targetAsset = cmd.asset ?? this.selectedAsset;
        const book = this.books[targetAsset];
        const mms = MM_ACCOUNTS[targetAsset];
        const treasury = this.ledger.getTreasury();
        const refPrice = book.getLastPrice();
        const cashInject = Math.min(treasury.cash, Math.max(refPrice * 6, 4000));
        if (cashInject >= 500) {
          this.ledger.transferCash(TREASURY_ACCOUNT_ID, mms[0], cashInject, false);
          this.emitEvent(
            'POLICY',
            'TREASURY_SUPPORT',
            `[${cmd.source ?? 'SYSTEM'}] Treasury injected ${cashInject.toLocaleString()} CR to ${mms[0]}.`,
          );
        }
        return null;
      }
    }
  }

  private consumeEventsSlice(): readonly EventLogItem[] {
    if (!this.eventsDirty && this.snapshot) {
      return this.snapshot.events;
    }
    this.eventsDirty = false;
    return this.events.slice().reverse();
  }

  private buildMetaSnapshot(): SimMetaSnapshot {
    return {
      runId: this.runId,
      version: this.version,
      tick: this.tick,
      seed: this.seed,
      running: this.running,
      speed: this.speed,
      selectedAsset: this.selectedAsset,
    };
  }

  private buildAssetsSnapshot(): Record<AssetId, AssetMarketSnapshot> {
    const result = {} as Record<AssetId, AssetMarketSnapshot>;
    for (const asset of ASSET_IDS) {
      const cfg = ASSET_CONFIGS[asset];
      const snap = this.books[asset].getSnapshot();
      const changeBps =
        snap.initialPrice > 0
          ? Math.round(((snap.lastPrice - snap.initialPrice) / snap.initialPrice) * 10_000)
          : null;
      const tickChangeBps =
        snap.prevPrice > 0
          ? Math.round(((snap.lastPrice - snap.prevPrice) / snap.prevPrice) * 10_000)
          : null;

      result[asset] = {
        asset,
        ticker: cfg.ticker,
        name: cfg.name,
        category: cfg.category,
        lastPrice: snap.lastPrice,
        prevPrice: snap.prevPrice,
        initialPrice: snap.initialPrice,
        changeBps,
        tickChangeBps,
        highPrice: snap.highPrice,
        lowPrice: snap.lowPrice,
        totalVolume: snap.totalVolume,
        bestBid: snap.bestBid,
        bestAsk: snap.bestAsk,
        spread: snap.spread,
        midPrice: snap.midPrice,
        emptyBookStreak: snap.emptyBookStreak,
        liquidityDepleted: snap.liquidityDepleted,
        producedTotal: this.ledger.getProducedTotal(asset),
        consumedTotal: this.ledger.getConsumedTotal(asset),
        candles: snap.candles,
        recentTrades: snap.recentTrades,
        bids: snap.bids,
        asks: snap.asks,
      };
    }
    return result;
  }

  private buildMacroSnapshot(): MacroSnapshot {
    const treasury = this.ledger.getTreasury();
    return {
      totalMoneySupply: this.ledger.getTotalMoneySupply(),
      initialMoneySupply: this.ledger.getInitialTotalCash(),
      netMintedCash: this.ledger.getNetMintedCash(),
      treasuryCash: treasury.cash,
      treasuryInventory: { ...treasury.inventory },
      cumulativeTaxCollected: this.ledger.getCumulativeTaxCollected(),
      cumulativeTaxRecycled: this.ledger.getCumulativeTaxRecycled(),
      taxRateBps: this.macro.getTaxRateBps(),
      effectiveDropRatePct: this.macro.getEffectiveDropRatePct(),
      panicLevel: this.macro.getPanicLevel(),
      inflationRatePct: this.macro.getInflationRatePct(this.tick),
      cpiIndex: this.macro.computeCpi(this.getMarkPrices()),
      giniCoefficient: this.macro.getCachedGini(),
      liquidityStatus: this.macro.getLiquidityStatus(),
      shocks: this.macro.getShockSnapshots(),
      leaderboard: this.macro.getCachedLeaderboard(),
    };
  }

  private buildPlayerSnapshot(): PlayerSnapshot {
    const acc = this.ledger.getAccount(PLAYER_ACCOUNT_ID);
    const markPrices = this.getMarkPrices();
    const equity = this.ledger.getAccountEquity(PLAYER_ACCOUNT_ID, markPrices);
    const pnl = equity - this.playerInitialEquity;
    const pnlPct =
      this.playerInitialEquity > 0
        ? Math.round((pnl / this.playerInitialEquity) * 10_000) / 100
        : null;

    const openOrders: PlayerOrderSummary[] = [];
    for (const asset of ASSET_IDS) {
      for (const o of this.books[asset].getAccountOpenOrders(PLAYER_ACCOUNT_ID)) {
        openOrders.push({
          orderId: o.orderId,
          asset: o.asset,
          side: o.side,
          price: o.price,
          originalQty: o.originalQty,
          remainingQty: o.remainingQty,
          lockedTaxRateBps: o.lockedTaxRateBps,
          createdTick: o.createdTick,
        });
      }
    }
    openOrders.sort((a, b) => b.orderId - a.orderId);

    return {
      accountId: PLAYER_ACCOUNT_ID,
      cash: acc.cash,
      frozenCash: acc.frozenCash,
      inventory: { ...acc.inventory },
      frozenInventory: { ...acc.frozenInventory },
      equity,
      initialEquity: this.playerInitialEquity,
      pnl,
      pnlPct,
      openOrders,
      lastReceipt: this.lastPlayerReceipt,
    };
  }

  private buildInterimSnapshotForPolicy(): SimSnapshot {
    return {
      meta: this.buildMetaSnapshot(),
      assets: this.buildAssetsSnapshot(),
      macro: this.buildMacroSnapshot(),
      strategies: this.snapshot.strategies,
      player: this.snapshot.player,
      events: this.snapshot.events,
      grok: this.snapshot.grok,
    };
  }

  private buildFullSnapshot(): SimSnapshot {
    this.version += 1;
    return {
      meta: this.buildMetaSnapshot(),
      assets: this.buildAssetsSnapshot(),
      macro: this.buildMacroSnapshot(),
      strategies: this.strategies.getSnapshot(),
      player: this.buildPlayerSnapshot(),
      events: this.consumeEventsSlice(),
      grok: this.grokAgent.getSnapshot(),
    };
  }

  private publishPatch(patch: Partial<SimSnapshot>): void {
    this.version += 1;
    const nextMeta = patch.meta
      ? { ...patch.meta, version: this.version }
      : { ...this.snapshot.meta, version: this.version };

    this.snapshot = {
      meta: nextMeta,
      assets: patch.assets ?? this.snapshot.assets,
      macro: patch.macro ?? this.snapshot.macro,
      strategies: patch.strategies ?? this.snapshot.strategies,
      player: patch.player ?? this.snapshot.player,
      events: patch.events ?? this.snapshot.events,
      grok: patch.grok ?? this.snapshot.grok,
    };
    this.notifyListeners();
  }

  private notifyListeners(): void {
    for (const listener of this.listeners) {
      listener();
    }
  }
}
