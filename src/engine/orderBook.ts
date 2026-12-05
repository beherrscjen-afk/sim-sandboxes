import { Ledger } from './ledger.ts';
import {
  ASSET_CONFIGS,
  AssetId,
  CancelReceipt,
  Candle,
  DepthLevel,
  MAX_CANDLES,
  MAX_TRADES,
  Order,
  OrderReceipt,
  RejectReason,
  SIM_BASE_UNIX_SEC,
  SIM_TICK_SECONDS,
  Side,
  OrderType,
  Trade,
  assertSafeNonNegInt,
  computeSafeNotional,
} from './types.ts';

export interface SubmitOrderInput {
  accountId: string;
  side: Side;
  orderType: OrderType;
  price?: number;
  qty: number;
  tick: number;
  taxRateBps: number;
  ttlTicks?: number | null;
  maxOpenOrdersPerAccount?: number;
}

export interface OrderIdCounter {
  nextOrderId: () => number;
  nextSeq: () => number;
  nextTradeId: () => number;
}

export class OrderBook {
  readonly asset: AssetId;
  private bids: Order[] = [];
  private asks: Order[] = [];
  private readonly orderIndex = new Map<number, Order>();

  private lastPrice: number;
  private prevPrice: number;
  private readonly initialPrice: number;
  private highPrice: number;
  private lowPrice: number;
  private totalVolume = 0;

  private candles: Candle[] = [];
  private recentTrades: Trade[] = [];
  private currentTickTrades: Trade[] = [];

  private emptyBookStreak = 0;
  private liquidityDepleted = false;

  constructor(
    asset: AssetId,
    private readonly ledger: Ledger,
    private readonly ids: OrderIdCounter,
  ) {
    this.asset = asset;
    const cfg = ASSET_CONFIGS[asset];
    this.initialPrice = cfg.initialPrice;
    this.lastPrice = cfg.initialPrice;
    this.prevPrice = cfg.initialPrice;
    this.highPrice = cfg.initialPrice;
    this.lowPrice = cfg.initialPrice;

    // Seed initial tick-0 candle using initial reference price and zero volume
    this.candles.push({
      tick: 0,
      time: SIM_BASE_UNIX_SEC,
      open: cfg.initialPrice,
      high: cfg.initialPrice,
      low: cfg.initialPrice,
      close: cfg.initialPrice,
      volume: 0,
    });
  }

  private sortBids(): void {
    this.bids.sort((a, b) => (b.price !== a.price ? b.price - a.price : a.seq - b.seq));
  }

  private sortAsks(): void {
    this.asks.sort((a, b) => (a.price !== b.price ? a.price - b.price : a.seq - b.seq));
  }

  private reject(
    input: SubmitOrderInput,
    reason: RejectReason,
    message: string,
  ): OrderReceipt {
    return {
      ok: false,
      orderId: null,
      status: 'REJECTED',
      asset: this.asset,
      side: input.side,
      orderType: input.orderType,
      requestedQty: Number.isSafeInteger(input.qty) && input.qty > 0 ? input.qty : 0,
      filledQty: 0,
      remainingQty: Number.isSafeInteger(input.qty) && input.qty > 0 ? input.qty : 0,
      restingQty: 0,
      cancelledQty: Number.isSafeInteger(input.qty) && input.qty > 0 ? input.qty : 0,
      totalNotional: 0,
      totalTax: 0,
      avgExecPrice: null,
      reason,
      message,
    };
  }

  getAccountOpenOrders(accountId: string): Order[] {
    const out: Order[] = [];
    for (const o of this.orderIndex.values()) {
      if (o.accountId === accountId) out.push(o);
    }
    return out;
  }

  getOpenOrderCount(accountId: string): number {
    let count = 0;
    for (const o of this.orderIndex.values()) {
      if (o.accountId === accountId) count += 1;
    }
    return count;
  }

  getBestBid(): number | null {
    return this.bids.length > 0 ? this.bids[0].price : null;
  }

  getBestAsk(): number | null {
    return this.asks.length > 0 ? this.asks[0].price : null;
  }

  getLastPrice(): number {
    return this.lastPrice;
  }

  getEmptyBookStreak(): number {
    return this.emptyBookStreak;
  }

  isLiquidityDepleted(): boolean {
    return this.liquidityDepleted;
  }

  setLiquidityDepleted(val: boolean): void {
    this.liquidityDepleted = val;
  }

  submitOrder(input: SubmitOrderInput): { receipt: OrderReceipt; trades: Trade[] } {
    if (!this.ledger.hasAccount(input.accountId)) {
      return {
        receipt: this.reject(input, 'UNKNOWN_ACCOUNT', `Unknown account: ${input.accountId}`),
        trades: [],
      };
    }

    if (!Number.isSafeInteger(input.qty) || input.qty <= 0) {
      return {
        receipt: this.reject(input, 'INVALID_QTY', 'Order quantity must be a positive integer.'),
        trades: [],
      };
    }

    const cfg = ASSET_CONFIGS[this.asset];
    if (input.orderType === 'LIMIT') {
      if (
        input.price === undefined ||
        !Number.isSafeInteger(input.price) ||
        input.price < cfg.minPrice ||
        input.price > cfg.maxPrice
      ) {
        return {
          receipt: this.reject(
            input,
            'INVALID_PRICE',
            `Limit price must be an integer in [${cfg.minPrice}, ${cfg.maxPrice}].`,
          ),
          trades: [],
        };
      }
    }

    if (
      input.maxOpenOrdersPerAccount !== undefined &&
      input.orderType === 'LIMIT' &&
      this.getOpenOrderCount(input.accountId) >= input.maxOpenOrdersPerAccount
    ) {
      return {
        receipt: this.reject(
          input,
          'MAX_OPEN_ORDERS',
          `Open order cap (${input.maxOpenOrdersPerAccount}) reached on ${this.asset}.`,
        ),
        trades: [],
      };
    }

    const acc = this.ledger.getAccount(input.accountId);
    const lockedTaxRateBps = assertSafeNonNegInt(input.taxRateBps, 'taxRateBps');

    if (input.orderType === 'LIMIT') {
      const limitPrice = input.price!;
      // Safe notional & tax validation
      try {
        computeSafeNotional(limitPrice, input.qty);
        this.ledger.computeRequiredBuyCash(limitPrice, input.qty, lockedTaxRateBps);
      } catch {
        return {
          receipt: this.reject(input, 'OVERFLOW_GUARD', 'Order value exceeds safe integer limit.'),
          trades: [],
        };
      }

      if (input.side === 'BUY') {
        const needed = this.ledger.computeRequiredBuyCash(limitPrice, input.qty, lockedTaxRateBps);
        if (acc.cash < needed) {
          return {
            receipt: this.reject(
              input,
              'INSUFFICIENT_FUNDS',
              `Insufficient cash: need ${needed} CR (incl. tax), available ${acc.cash} CR.`,
            ),
            trades: [],
          };
        }
      } else {
        if (acc.inventory[this.asset] < input.qty) {
          return {
            receipt: this.reject(
              input,
              'INSUFFICIENT_INVENTORY',
              `Insufficient ${this.asset}: need ${input.qty}, available ${acc.inventory[this.asset]}.`,
            ),
            trades: [],
          };
        }
      }
    } else {
      // MARKET order upfront sanity checks
      const oppositeSide = input.side === 'BUY' ? this.asks : this.bids;
      if (oppositeSide.length === 0) {
        return {
          receipt: this.reject(
            input,
            'EMPTY_BOOK',
            `Empty ${input.side === 'BUY' ? 'ask' : 'bid'} book on ${this.asset}.`,
          ),
          trades: [],
        };
      }
      if (input.side === 'BUY') {
        const bestAsk = oppositeSide[0];
        if (bestAsk.accountId === input.accountId) {
          return {
            receipt: this.reject(
              input,
              'SELF_TRADE_PREVENTED',
              'Market buy blocked: best ask belongs to your own account.',
            ),
            trades: [],
          };
        }
        const affordable = this.ledger.maxAffordableMarketBuyQty(
          input.accountId,
          bestAsk.price,
          1,
          lockedTaxRateBps,
        );
        if (affordable === 0) {
          return {
            receipt: this.reject(
              input,
              'INSUFFICIENT_FUNDS',
              `Insufficient cash for 1 ${this.asset} at best ask ${bestAsk.price} CR.`,
            ),
            trades: [],
          };
        }
      } else {
        if (acc.inventory[this.asset] < input.qty) {
          return {
            receipt: this.reject(
              input,
              'INSUFFICIENT_INVENTORY',
              `Insufficient ${this.asset}: need ${input.qty}, available ${acc.inventory[this.asset]}.`,
            ),
            trades: [],
          };
        }
      }
    }

    const orderId = this.ids.nextOrderId();
    const seq = this.ids.nextSeq();
    const limitPrice = input.orderType === 'LIMIT' ? input.price! : 0;
    const expiresAtTick =
      input.orderType === 'LIMIT' && input.ttlTicks != null ? input.tick + input.ttlTicks : null;

    const incoming: Order = {
      orderId,
      accountId: input.accountId,
      asset: this.asset,
      side: input.side,
      orderType: input.orderType,
      price: limitPrice,
      originalQty: input.qty,
      remainingQty: input.qty,
      lockedTaxRateBps,
      createdTick: input.tick,
      expiresAtTick,
      seq,
    };

    // Escrow limit orders before matching so partial fills & price improvement refund cleanly
    if (incoming.orderType === 'LIMIT') {
      if (incoming.side === 'BUY') {
        this.ledger.freezeLimitBuy(
          incoming.accountId,
          incoming.orderId,
          this.asset,
          incoming.price,
          incoming.originalQty,
          incoming.lockedTaxRateBps,
        );
      } else {
        this.ledger.freezeLimitSell(incoming.accountId, incoming.orderId, this.asset, incoming.originalQty);
      }
    }

    const trades: Trade[] = [];
    let totalNotional = 0;
    let totalTax = 0;
    let stopReason: RejectReason | null = null;
    const oppositeBook = incoming.side === 'BUY' ? this.asks : this.bids;

    while (incoming.remainingQty > 0 && oppositeBook.length > 0) {
      const resting = oppositeBook[0];

      // Price check for limit orders
      if (incoming.orderType === 'LIMIT') {
        if (incoming.side === 'BUY' && resting.price > incoming.price) break;
        if (incoming.side === 'SELL' && resting.price < incoming.price) break;
      }

      // Self-trade prevention: block crossing own resting order without bypassing price priority
      if (resting.accountId === incoming.accountId) {
        stopReason = 'SELF_TRADE_PREVENTED';
        break;
      }

      let maxFill = Math.min(incoming.remainingQty, resting.remainingQty);
      let budgetCapped = false;

      if (incoming.orderType === 'MARKET' && incoming.side === 'BUY') {
        const affordable = this.ledger.maxAffordableMarketBuyQty(
          incoming.accountId,
          resting.price,
          maxFill,
          incoming.lockedTaxRateBps,
        );
        if (affordable === 0) {
          stopReason = 'INSUFFICIENT_FUNDS';
          break;
        }
        if (affordable < maxFill) {
          budgetCapped = true;
        }
        maxFill = affordable;
      }

      const execPrice = resting.price; // Execute at resting maker price
      const fillQty = maxFill;
      const buyerIsIncoming = incoming.side === 'BUY';
      const buyerOrder = buyerIsIncoming ? incoming : resting;
      const sellerOrder = buyerIsIncoming ? resting : incoming;

      const newBuyerRemainingQty = buyerOrder.remainingQty - fillQty;
      const buyerIsEscrowed = buyerIsIncoming ? incoming.orderType === 'LIMIT' : true;
      const sellerIsEscrowed = buyerIsIncoming ? true : incoming.orderType === 'LIMIT';

      const settled = this.ledger.settleTrade({
        asset: this.asset,
        execPrice,
        fillQty,
        buyerId: buyerOrder.accountId,
        sellerId: sellerOrder.accountId,
        buyOrderId: buyerOrder.orderId,
        sellOrderId: sellerOrder.orderId,
        buyerIsEscrowed,
        sellerIsEscrowed,
        lockedTaxRateBps: buyerOrder.lockedTaxRateBps,
        newBuyerRemainingQty,
        buyerLimitPrice: buyerOrder.price,
      });

      incoming.remainingQty -= fillQty;
      resting.remainingQty -= fillQty;

      if (resting.remainingQty === 0) {
        oppositeBook.shift();
        this.orderIndex.delete(resting.orderId);
      }

      const trade: Trade = {
        tradeId: this.ids.nextTradeId(),
        tick: input.tick,
        time: SIM_BASE_UNIX_SEC + input.tick * SIM_TICK_SECONDS,
        asset: this.asset,
        price: execPrice,
        qty: fillQty,
        notional: settled.notional,
        tax: settled.tax,
        takerOrderId: incoming.orderId,
        makerOrderId: resting.orderId,
        buyerId: buyerOrder.accountId,
        sellerId: sellerOrder.accountId,
        aggressorSide: incoming.side,
      };

      trades.push(trade);
      this.recordTrade(trade);

      totalNotional += settled.notional;
      totalTax += settled.tax;

      if (budgetCapped && incoming.remainingQty > 0) {
        stopReason = 'INSUFFICIENT_FUNDS';
        break;
      }
    }

    const filledQty = incoming.originalQty - incoming.remainingQty;
    let restingQty = 0;
    let cancelledQty = 0;
    let status: OrderReceipt['status'];
    let finalReason: RejectReason | null = stopReason;

    if (incoming.remainingQty === 0) {
      status = 'FILLED';
      finalReason = null;
    } else if (incoming.orderType === 'LIMIT' && stopReason !== 'SELF_TRADE_PREVENTED') {
      // Rest remaining quantity on book
      restingQty = incoming.remainingQty;
      if (incoming.side === 'BUY') {
        this.bids.push(incoming);
        this.sortBids();
      } else {
        this.asks.push(incoming);
        this.sortAsks();
      }
      this.orderIndex.set(incoming.orderId, incoming);
      status = filledQty > 0 ? 'PARTIAL' : 'OPEN';
      finalReason = null;
    } else {
      // Cancelled remainder (market exhausted / insufficient funds / self-trade prevented)
      cancelledQty = incoming.remainingQty;
      if (incoming.orderType === 'LIMIT') {
        this.ledger.releaseOrderEscrow(incoming.orderId);
      }
      if (incoming.orderType === 'MARKET' && !finalReason && oppositeBook.length === 0) {
        finalReason = 'EMPTY_BOOK';
      }
      status = filledQty > 0 ? 'PARTIAL' : stopReason ? 'REJECTED' : 'CANCELLED';
    }

    const ok = filledQty > 0 || restingQty > 0;
    const avgExecPrice = filledQty > 0 ? Math.round(totalNotional / filledQty) : null;
    const message = this.formatReceiptMessage(status, filledQty, restingQty, cancelledQty, finalReason);

    return {
      receipt: {
        ok,
        orderId: ok || filledQty > 0 ? incoming.orderId : null,
        status,
        asset: this.asset,
        side: incoming.side,
        orderType: incoming.orderType,
        requestedQty: incoming.originalQty,
        filledQty,
        remainingQty: incoming.remainingQty,
        restingQty,
        cancelledQty,
        totalNotional,
        totalTax,
        avgExecPrice,
        reason: finalReason,
        message,
      },
      trades,
    };
  }

  private formatReceiptMessage(
    status: OrderReceipt['status'],
    filledQty: number,
    restingQty: number,
    cancelledQty: number,
    reason: RejectReason | null,
  ): string {
    if (status === 'FILLED') return `Filled ${filledQty} ${this.asset}.`;
    if (status === 'OPEN') return `Resting ${restingQty} ${this.asset} on book.`;
    if (status === 'PARTIAL' && restingQty > 0) {
      return `Filled ${filledQty}, resting ${restingQty} ${this.asset}.`;
    }
    if (status === 'PARTIAL' && cancelledQty > 0) {
      return `Filled ${filledQty}, cancelled ${cancelledQty} (${reason ?? 'UNFILLED'}).`;
    }
    return `Rejected (${reason ?? 'CANCELLED'}): 0 filled, ${cancelledQty} cancelled.`;
  }

  cancelOrder(orderId: number, requesterId?: string): CancelReceipt {
    const order = this.orderIndex.get(orderId);
    if (!order) {
      return {
        ok: false,
        orderId,
        asset: this.asset,
        releasedQty: 0,
        releasedCash: 0,
        reason: 'ORDER_NOT_FOUND',
        message: `Order #${orderId} not found on ${this.asset}.`,
      };
    }
    if (requesterId && order.accountId !== requesterId) {
      return {
        ok: false,
        orderId,
        asset: this.asset,
        releasedQty: 0,
        releasedCash: 0,
        reason: 'UNAUTHORIZED_CANCEL',
        message: `Account ${requesterId} cannot cancel order #${orderId}.`,
      };
    }

    this.removeOrderFromBook(order);
    const released = this.ledger.releaseOrderEscrow(orderId);
    return {
      ok: true,
      orderId,
      asset: this.asset,
      releasedQty: released.releasedQty,
      releasedCash: released.releasedCash,
      reason: null,
      message: `Cancelled order #${orderId}.`,
    };
  }

  cancelAccountOrders(accountId: string, side?: Side): number {
    const targets: Order[] = [];
    for (const o of this.orderIndex.values()) {
      if (o.accountId === accountId && (!side || o.side === side)) {
        targets.push(o);
      }
    }
    for (const o of targets) {
      this.removeOrderFromBook(o);
      this.ledger.releaseOrderEscrow(o.orderId);
    }
    return targets.length;
  }

  purgeExpiredOrders(currentTick: number): number {
    const expired: Order[] = [];
    for (const o of this.orderIndex.values()) {
      if (o.expiresAtTick !== null && o.expiresAtTick <= currentTick) {
        expired.push(o);
      }
    }
    for (const o of expired) {
      this.removeOrderFromBook(o);
      this.ledger.releaseOrderEscrow(o.orderId);
    }
    return expired.length;
  }

  private removeOrderFromBook(order: Order): void {
    this.orderIndex.delete(order.orderId);
    const arr = order.side === 'BUY' ? this.bids : this.asks;
    const idx = arr.findIndex((o) => o.orderId === order.orderId);
    if (idx !== -1) arr.splice(idx, 1);
  }

  private recordTrade(trade: Trade): void {
    this.prevPrice = this.lastPrice;
    this.lastPrice = trade.price;
    if (trade.price > this.highPrice) this.highPrice = trade.price;
    if (trade.price < this.lowPrice) this.lowPrice = trade.price;
    this.totalVolume += trade.qty;
    this.currentTickTrades.push(trade);
    this.recentTrades.push(trade);
    if (this.recentTrades.length > MAX_TRADES) {
      this.recentTrades = this.recentTrades.slice(-MAX_TRADES);
    }
  }

  /** Finalize candle for the completed tick and update empty-book streak */
  finalizeTick(tick: number): void {
    const time = SIM_BASE_UNIX_SEC + tick * SIM_TICK_SECONDS;
    const trades = this.currentTickTrades;
    let candle: Candle;
    if (trades.length === 0) {
      candle = {
        tick,
        time,
        open: this.lastPrice,
        high: this.lastPrice,
        low: this.lastPrice,
        close: this.lastPrice,
        volume: 0,
      };
    } else {
      let high = trades[0].price;
      let low = trades[0].price;
      let vol = 0;
      for (const t of trades) {
        if (t.price > high) high = t.price;
        if (t.price < low) low = t.price;
        vol += t.qty;
      }
      candle = {
        tick,
        time,
        open: trades[0].price,
        high,
        low,
        close: trades[trades.length - 1].price,
        volume: vol,
      };
    }
    this.currentTickTrades = [];

    // Update or append candle (handles tick=0 or paused manual trades on current tick)
    const lastCandle = this.candles[this.candles.length - 1];
    if (lastCandle && lastCandle.tick === tick) {
      if (candle.volume > 0) {
        lastCandle.high = Math.max(lastCandle.high, candle.high);
        lastCandle.low = Math.min(lastCandle.low, candle.low);
        lastCandle.close = candle.close;
        lastCandle.volume += candle.volume;
      }
    } else {
      this.candles.push(candle);
      if (this.candles.length > MAX_CANDLES) {
        this.candles = this.candles.slice(-MAX_CANDLES);
      }
    }

    if (this.bids.length === 0 || this.asks.length === 0) {
      this.emptyBookStreak += 1;
    } else {
      this.emptyBookStreak = 0;
      this.liquidityDepleted = false;
    }
  }

  /** Used if a player places a manual trade while simulation is paused */
  syncPausedCurrentTickCandle(tick: number): void {
    if (this.currentTickTrades.length === 0) return;
    const trades = this.currentTickTrades;
    const lastCandle = this.candles[this.candles.length - 1];
    let high = trades[0].price;
    let low = trades[0].price;
    let vol = 0;
    for (const t of trades) {
      if (t.price > high) high = t.price;
      if (t.price < low) low = t.price;
      vol += t.qty;
    }
    if (lastCandle && lastCandle.tick === tick) {
      const wasEmpty = lastCandle.volume === 0;
      lastCandle.open = wasEmpty ? trades[0].price : lastCandle.open;
      lastCandle.high = wasEmpty ? high : Math.max(lastCandle.high, high);
      lastCandle.low = wasEmpty ? low : Math.min(lastCandle.low, low);
      lastCandle.close = trades[trades.length - 1].price;
      lastCandle.volume += vol;
    } else {
      this.candles.push({
        tick,
        time: SIM_BASE_UNIX_SEC + tick * SIM_TICK_SECONDS,
        open: trades[0].price,
        high,
        low,
        close: trades[trades.length - 1].price,
        volume: vol,
      });
      if (this.candles.length > MAX_CANDLES) {
        this.candles = this.candles.slice(-MAX_CANDLES);
      }
    }
    this.currentTickTrades = [];
  }

  getDepthLevels(side: Side, maxLevels = 5): DepthLevel[] {
    const src = side === 'BUY' ? this.bids : this.asks;
    const levels: DepthLevel[] = [];
    let cum = 0;
    for (const o of src) {
      const last = levels[levels.length - 1];
      if (last && last.price === o.price) {
        last.qty += o.remainingQty;
        last.orderCount += 1;
        cum += o.remainingQty;
        last.cumulativeQty = cum;
      } else {
        if (levels.length >= maxLevels) break;
        cum += o.remainingQty;
        levels.push({
          price: o.price,
          qty: o.remainingQty,
          orderCount: 1,
          cumulativeQty: cum,
        });
      }
    }
    return levels;
  }

  getCandles(): readonly Candle[] {
    return this.candles.slice();
  }

  getRecentTrades(): readonly Trade[] {
    return this.recentTrades.slice();
  }

  getSnapshot(): {
    lastPrice: number;
    prevPrice: number;
    initialPrice: number;
    highPrice: number;
    lowPrice: number;
    totalVolume: number;
    bestBid: number | null;
    bestAsk: number | null;
    spread: number | null;
    midPrice: number | null;
    emptyBookStreak: number;
    liquidityDepleted: boolean;
    candles: readonly Candle[];
    recentTrades: readonly Trade[];
    bids: readonly DepthLevel[];
    asks: readonly DepthLevel[];
  } {
    const bestBid = this.getBestBid();
    const bestAsk = this.getBestAsk();
    const spread = bestBid !== null && bestAsk !== null ? bestAsk - bestBid : null;
    const midPrice =
      bestBid !== null && bestAsk !== null ? Math.floor((bestBid + bestAsk) / 2) : null;

    return {
      lastPrice: this.lastPrice,
      prevPrice: this.prevPrice,
      initialPrice: this.initialPrice,
      highPrice: this.highPrice,
      lowPrice: this.lowPrice,
      totalVolume: this.totalVolume,
      bestBid,
      bestAsk,
      spread,
      midPrice,
      emptyBookStreak: this.emptyBookStreak,
      liquidityDepleted: this.liquidityDepleted,
      candles: this.candles.map((c) => ({ ...c })),
      recentTrades: this.recentTrades.slice().reverse(),
      bids: this.getDepthLevels('BUY', 5),
      asks: this.getDepthLevels('SELL', 5),
    };
  }
}
