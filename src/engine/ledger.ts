import {
  ASSET_IDS,
  AgentRole,
  AssetId,
  Side,
  TREASURY_ACCOUNT_ID,
  assertSafeNonNegInt,
  computeSafeNotional,
  computeTax,
} from './types.ts';

export interface LedgerAccount {
  id: string;
  role: AgentRole;
  cash: number;
  frozenCash: number;
  inventory: Record<AssetId, number>;
  frozenInventory: Record<AssetId, number>;
}

export interface OrderEscrow {
  orderId: number;
  accountId: string;
  asset: AssetId;
  side: Side;
  limitPrice: number;
  lockedTaxRateBps: number;
  frozenAmount: number;
}

export interface TradeSettlementParams {
  asset: AssetId;
  execPrice: number;
  fillQty: number;
  buyerId: string;
  sellerId: string;
  buyOrderId: number;
  sellOrderId: number;
  buyerIsEscrowed: boolean;
  sellerIsEscrowed: boolean;
  lockedTaxRateBps: number;
  newBuyerRemainingQty: number;
  buyerLimitPrice: number;
}

export interface TradeSettlementResult {
  notional: number;
  tax: number;
  buyerPaid: number;
}

export interface ConservationReport {
  ok: boolean;
  errors: string[];
  totalCash: number;
  expectedCash: number;
  totalFrozenCash: number;
  escrowedBuyCash: number;
  assets: Record<
    AssetId,
    {
      actual: number;
      expected: number;
      frozen: number;
      escrowed: number;
    }
  >;
}

function emptyInventory(): Record<AssetId, number> {
  return { RELIC: 0, CORE: 0, MEDS: 0 };
}

export class Ledger {
  private readonly accounts = new Map<string, LedgerAccount>();
  private readonly orderEscrows = new Map<number, OrderEscrow>();

  private initialTotalCash = 0;
  private netMintedCash = 0;
  private cumulativeTaxCollected = 0;
  private cumulativeTaxRecycled = 0;

  private readonly initialInventory: Record<AssetId, number> = emptyInventory();
  private readonly producedInventory: Record<AssetId, number> = emptyInventory();
  private readonly consumedInventory: Record<AssetId, number> = emptyInventory();

  constructor(initialTreasuryCash = 0, initialTreasuryInventory: Partial<Record<AssetId, number>> = {}) {
    this.createAccount(TREASURY_ACCOUNT_ID, 'TREASURY', initialTreasuryCash, initialTreasuryInventory);
  }

  createAccount(
    id: string,
    role: AgentRole,
    initialCash = 0,
    initialInv: Partial<Record<AssetId, number>> = {},
  ): LedgerAccount {
    if (this.accounts.has(id)) {
      throw new Error(`Account already exists: ${id}`);
    }
    assertSafeNonNegInt(initialCash, `initialCash(${id})`);
    const inventory = emptyInventory();
    for (const asset of ASSET_IDS) {
      const qty = initialInv[asset] ?? 0;
      assertSafeNonNegInt(qty, `initialInv(${id},${asset})`);
      inventory[asset] = qty;
      this.initialInventory[asset] = assertSafeNonNegInt(
        this.initialInventory[asset] + qty,
        `totalInitialInv(${asset})`,
      );
    }
    this.initialTotalCash = assertSafeNonNegInt(
      this.initialTotalCash + initialCash,
      'initialTotalCash',
    );
    const account: LedgerAccount = {
      id,
      role,
      cash: initialCash,
      frozenCash: 0,
      inventory,
      frozenInventory: emptyInventory(),
    };
    this.accounts.set(id, account);
    return account;
  }

  hasAccount(id: string): boolean {
    return this.accounts.has(id);
  }

  getAccount(id: string): LedgerAccount {
    const acc = this.accounts.get(id);
    if (!acc) {
      throw new Error(`Unknown account: ${id}`);
    }
    return acc;
  }

  getAllAccounts(): IterableIterator<LedgerAccount> {
    return this.accounts.values();
  }

  getTreasury(): LedgerAccount {
    return this.getAccount(TREASURY_ACCOUNT_ID);
  }

  getInitialTotalCash(): number {
    return this.initialTotalCash;
  }

  getNetMintedCash(): number {
    return this.netMintedCash;
  }

  getCumulativeTaxCollected(): number {
    return this.cumulativeTaxCollected;
  }

  getCumulativeTaxRecycled(): number {
    return this.cumulativeTaxRecycled;
  }

  getProducedTotal(asset: AssetId): number {
    return this.producedInventory[asset];
  }

  getConsumedTotal(asset: AssetId): number {
    return this.consumedInventory[asset];
  }

  getTotalMoneySupply(): number {
    let total = 0;
    for (const acc of this.accounts.values()) {
      total = assertSafeNonNegInt(total + acc.cash + acc.frozenCash, 'totalMoneySupply');
    }
    return total;
  }

  getTotalMarketInventory(asset: AssetId, excludeTreasury = true): number {
    let total = 0;
    for (const acc of this.accounts.values()) {
      if (excludeTreasury && acc.id === TREASURY_ACCOUNT_ID) continue;
      total += acc.inventory[asset] + acc.frozenInventory[asset];
    }
    return total;
  }

  getAccountEquity(id: string, markPrices: Record<AssetId, number>): number {
    const acc = this.getAccount(id);
    let equity = acc.cash + acc.frozenCash;
    for (const asset of ASSET_IDS) {
      const qty = acc.inventory[asset] + acc.frozenInventory[asset];
      if (qty > 0) {
        equity += computeSafeNotional(markPrices[asset], qty);
      }
    }
    return assertSafeNonNegInt(equity, `equity(${id})`);
  }

  mintCash(accountId: string, amount: number): void {
    assertSafeNonNegInt(amount, 'mintAmount');
    if (amount === 0) return;
    const acc = this.getAccount(accountId);
    acc.cash = assertSafeNonNegInt(acc.cash + amount, `cash(${accountId})`);
    this.netMintedCash = assertSafeNonNegInt(this.netMintedCash + amount, 'netMintedCash');
  }

  burnCash(accountId: string, amount: number): number {
    assertSafeNonNegInt(amount, 'burnAmount');
    if (amount === 0) return 0;
    const acc = this.getAccount(accountId);
    const actual = Math.min(amount, acc.cash, this.netMintedCash);
    if (actual <= 0) return 0;
    acc.cash = assertSafeNonNegInt(acc.cash - actual, `cash(${accountId})`);
    this.netMintedCash = assertSafeNonNegInt(this.netMintedCash - actual, 'netMintedCash');
    return actual;
  }

  transferCash(fromId: string, toId: string, amount: number, isTaxRecycle = false): boolean {
    assertSafeNonNegInt(amount, 'transferCashAmount');
    if (amount === 0) return true;
    const from = this.getAccount(fromId);
    const to = this.getAccount(toId);
    if (from.cash < amount) return false;
    from.cash = assertSafeNonNegInt(from.cash - amount, `from.cash(${fromId})`);
    to.cash = assertSafeNonNegInt(to.cash + amount, `to.cash(${toId})`);
    if (isTaxRecycle) {
      this.cumulativeTaxRecycled = assertSafeNonNegInt(
        this.cumulativeTaxRecycled + amount,
        'cumulativeTaxRecycled',
      );
    }
    return true;
  }

  transferInventory(fromId: string, toId: string, asset: AssetId, qty: number): boolean {
    assertSafeNonNegInt(qty, 'transferQty');
    if (qty === 0) return true;
    const from = this.getAccount(fromId);
    const to = this.getAccount(toId);
    if (from.inventory[asset] < qty) return false;
    from.inventory[asset] = assertSafeNonNegInt(
      from.inventory[asset] - qty,
      `from.inv(${fromId},${asset})`,
    );
    to.inventory[asset] = assertSafeNonNegInt(
      to.inventory[asset] + qty,
      `to.inv(${toId},${asset})`,
    );
    return true;
  }

  produceInventory(accountId: string, asset: AssetId, qty: number): void {
    assertSafeNonNegInt(qty, 'produceQty');
    if (qty === 0) return;
    const acc = this.getAccount(accountId);
    acc.inventory[asset] = assertSafeNonNegInt(
      acc.inventory[asset] + qty,
      `inv(${accountId},${asset})`,
    );
    this.producedInventory[asset] = assertSafeNonNegInt(
      this.producedInventory[asset] + qty,
      `produced(${asset})`,
    );
  }

  consumeInventory(accountId: string, asset: AssetId, qty: number): boolean {
    assertSafeNonNegInt(qty, 'consumeQty');
    if (qty === 0) return true;
    const acc = this.getAccount(accountId);
    if (acc.inventory[asset] < qty) return false;
    acc.inventory[asset] = assertSafeNonNegInt(
      acc.inventory[asset] - qty,
      `inv(${accountId},${asset})`,
    );
    this.consumedInventory[asset] = assertSafeNonNegInt(
      this.consumedInventory[asset] + qty,
      `consumed(${asset})`,
    );
    return true;
  }

  computeRequiredBuyCash(limitPrice: number, qty: number, taxRateBps: number): number {
    const notional = computeSafeNotional(limitPrice, qty);
    const tax = computeTax(notional, taxRateBps);
    return assertSafeNonNegInt(notional + tax, 'requiredBuyCash');
  }

  canAffordLimitBuy(accountId: string, limitPrice: number, qty: number, taxRateBps: number): boolean {
    const acc = this.accounts.get(accountId);
    if (!acc) return false;
    const required = this.computeRequiredBuyCash(limitPrice, qty, taxRateBps);
    return acc.cash >= required;
  }

  maxAffordableMarketBuyQty(
    accountId: string,
    askPrice: number,
    maxQty: number,
    taxRateBps: number,
  ): number {
    assertSafeNonNegInt(askPrice, 'askPrice');
    assertSafeNonNegInt(maxQty, 'maxQty');
    if (askPrice === 0 || maxQty === 0) return 0;
    const acc = this.getAccount(accountId);
    if (acc.cash <= 0) return 0;

    const fullCost = this.computeRequiredBuyCash(askPrice, maxQty, taxRateBps);
    if (acc.cash >= fullCost) return maxQty;

    const denom = BigInt(askPrice) * BigInt(10_000 + taxRateBps);
    let q = Number((BigInt(acc.cash) * 10_000n) / denom);
    if (q > maxQty) q = maxQty;
    if (q < 0) q = 0;

    while (q < maxQty && this.computeRequiredBuyCash(askPrice, q + 1, taxRateBps) <= acc.cash) {
      q += 1;
    }
    while (q > 0 && this.computeRequiredBuyCash(askPrice, q, taxRateBps) > acc.cash) {
      q -= 1;
    }
    return q;
  }

  freezeLimitBuy(
    accountId: string,
    orderId: number,
    asset: AssetId,
    limitPrice: number,
    qty: number,
    lockedTaxRateBps: number,
  ): number {
    assertSafeNonNegInt(qty, 'freezeBuyQty');
    if (qty <= 0) throw new Error('freezeBuyQty must be > 0');
    if (this.orderEscrows.has(orderId)) {
      throw new Error(`Duplicate order escrow: ${orderId}`);
    }
    const acc = this.getAccount(accountId);
    const required = this.computeRequiredBuyCash(limitPrice, qty, lockedTaxRateBps);
    if (acc.cash < required) {
      throw new Error(`Insufficient cash to freeze for order ${orderId}: have ${acc.cash}, need ${required}`);
    }
    acc.cash = assertSafeNonNegInt(acc.cash - required, 'acc.cash');
    acc.frozenCash = assertSafeNonNegInt(acc.frozenCash + required, 'acc.frozenCash');
    this.orderEscrows.set(orderId, {
      orderId,
      accountId,
      asset,
      side: 'BUY',
      limitPrice,
      lockedTaxRateBps,
      frozenAmount: required,
    });
    return required;
  }

  freezeLimitSell(accountId: string, orderId: number, asset: AssetId, qty: number): number {
    assertSafeNonNegInt(qty, 'freezeSellQty');
    if (qty <= 0) throw new Error('freezeSellQty must be > 0');
    if (this.orderEscrows.has(orderId)) {
      throw new Error(`Duplicate order escrow: ${orderId}`);
    }
    const acc = this.getAccount(accountId);
    if (acc.inventory[asset] < qty) {
      throw new Error(
        `Insufficient inventory to freeze for order ${orderId}: have ${acc.inventory[asset]}, need ${qty}`,
      );
    }
    acc.inventory[asset] = assertSafeNonNegInt(acc.inventory[asset] - qty, 'acc.inventory');
    acc.frozenInventory[asset] = assertSafeNonNegInt(
      acc.frozenInventory[asset] + qty,
      'acc.frozenInventory',
    );
    this.orderEscrows.set(orderId, {
      orderId,
      accountId,
      asset,
      side: 'SELL',
      limitPrice: 0,
      lockedTaxRateBps: 0,
      frozenAmount: qty,
    });
    return qty;
  }

  releaseOrderEscrow(orderId: number): { releasedCash: number; releasedQty: number } {
    const escrow = this.orderEscrows.get(orderId);
    if (!escrow) {
      return { releasedCash: 0, releasedQty: 0 };
    }
    const acc = this.getAccount(escrow.accountId);
    this.orderEscrows.delete(orderId);
    if (escrow.side === 'BUY') {
      const amt = escrow.frozenAmount;
      if (acc.frozenCash < amt) {
        throw new Error(`Corrupt frozenCash for ${escrow.accountId}: ${acc.frozenCash} < ${amt}`);
      }
      acc.frozenCash = assertSafeNonNegInt(acc.frozenCash - amt, 'acc.frozenCash');
      acc.cash = assertSafeNonNegInt(acc.cash + amt, 'acc.cash');
      return { releasedCash: amt, releasedQty: 0 };
    }
    const qty = escrow.frozenAmount;
    if (acc.frozenInventory[escrow.asset] < qty) {
      throw new Error(
        `Corrupt frozenInventory for ${escrow.accountId}: ${acc.frozenInventory[escrow.asset]} < ${qty}`,
      );
    }
    acc.frozenInventory[escrow.asset] = assertSafeNonNegInt(
      acc.frozenInventory[escrow.asset] - qty,
      'acc.frozenInventory',
    );
    acc.inventory[escrow.asset] = assertSafeNonNegInt(
      acc.inventory[escrow.asset] + qty,
      'acc.inventory',
    );
    return { releasedCash: 0, releasedQty: qty };
  }

  settleTrade(params: TradeSettlementParams): TradeSettlementResult {
    const {
      asset,
      execPrice,
      fillQty,
      buyerId,
      sellerId,
      buyOrderId,
      sellOrderId,
      buyerIsEscrowed,
      sellerIsEscrowed,
      lockedTaxRateBps,
      newBuyerRemainingQty,
      buyerLimitPrice,
    } = params;

    if (buyerId === sellerId) {
      throw new Error(`Self-trade forbidden in ledger settlement: ${buyerId}`);
    }
    assertSafeNonNegInt(execPrice, 'execPrice');
    assertSafeNonNegInt(fillQty, 'fillQty');
    if (execPrice <= 0 || fillQty <= 0) {
      throw new Error(`Invalid execPrice=${execPrice} or fillQty=${fillQty}`);
    }

    const buyer = this.getAccount(buyerId);
    const seller = this.getAccount(sellerId);
    const treasury = this.getTreasury();

    const notional = computeSafeNotional(execPrice, fillQty);
    const tax = computeTax(notional, lockedTaxRateBps);
    const buyerPaid = assertSafeNonNegInt(notional + tax, 'buyerPaid');

    if (buyerIsEscrowed) {
      const escrow = this.orderEscrows.get(buyOrderId);
      if (!escrow || escrow.side !== 'BUY' || escrow.accountId !== buyerId) {
        throw new Error(`Missing or invalid buy escrow for order ${buyOrderId}`);
      }
      if (escrow.frozenAmount < buyerPaid || buyer.frozenCash < buyerPaid) {
        throw new Error(
          `Buy escrow underflow for order ${buyOrderId}: frozen=${escrow.frozenAmount}, paid=${buyerPaid}`,
        );
      }
      escrow.frozenAmount = assertSafeNonNegInt(escrow.frozenAmount - buyerPaid, 'escrow.frozenAmount');
      buyer.frozenCash = assertSafeNonNegInt(buyer.frozenCash - buyerPaid, 'buyer.frozenCash');

      const requiredRemaining =
        newBuyerRemainingQty > 0
          ? this.computeRequiredBuyCash(buyerLimitPrice, newBuyerRemainingQty, lockedTaxRateBps)
          : 0;
      const refund = escrow.frozenAmount - requiredRemaining;
      if (refund < 0) {
        throw new Error(`Negative escrow refund for order ${buyOrderId}: ${refund}`);
      }
      if (refund > 0) {
        if (buyer.frozenCash < refund) {
          throw new Error(`FrozenCash refund underflow for order ${buyOrderId}`);
        }
        escrow.frozenAmount = assertSafeNonNegInt(escrow.frozenAmount - refund, 'escrow.frozenAmount');
        buyer.frozenCash = assertSafeNonNegInt(buyer.frozenCash - refund, 'buyer.frozenCash');
        buyer.cash = assertSafeNonNegInt(buyer.cash + refund, 'buyer.cash');
      }
      if (newBuyerRemainingQty === 0) {
        if (escrow.frozenAmount !== 0) {
          throw new Error(`Non-zero residual escrow after fill on order ${buyOrderId}`);
        }
        this.orderEscrows.delete(buyOrderId);
      }
    } else {
      if (buyer.cash < buyerPaid) {
        throw new Error(`Buyer ${buyerId} insufficient cash ${buyer.cash} < ${buyerPaid}`);
      }
      buyer.cash = assertSafeNonNegInt(buyer.cash - buyerPaid, 'buyer.cash');
    }

    if (sellerIsEscrowed) {
      const sellEscrow = this.orderEscrows.get(sellOrderId);
      if (!sellEscrow || sellEscrow.side !== 'SELL' || sellEscrow.accountId !== sellerId) {
        throw new Error(`Missing or invalid sell escrow for order ${sellOrderId}`);
      }
      if (sellEscrow.frozenAmount < fillQty || seller.frozenInventory[asset] < fillQty) {
        throw new Error(`Sell escrow underflow for order ${sellOrderId}`);
      }
      sellEscrow.frozenAmount = assertSafeNonNegInt(
        sellEscrow.frozenAmount - fillQty,
        'sellEscrow.frozenAmount',
      );
      seller.frozenInventory[asset] = assertSafeNonNegInt(
        seller.frozenInventory[asset] - fillQty,
        'seller.frozenInventory',
      );
      if (sellEscrow.frozenAmount === 0) {
        this.orderEscrows.delete(sellOrderId);
      }
    } else {
      if (seller.inventory[asset] < fillQty) {
        throw new Error(`Seller ${sellerId} insufficient inventory for ${asset}`);
      }
      seller.inventory[asset] = assertSafeNonNegInt(
        seller.inventory[asset] - fillQty,
        'seller.inventory',
      );
    }

    seller.cash = assertSafeNonNegInt(seller.cash + notional, 'seller.cash');
    treasury.cash = assertSafeNonNegInt(treasury.cash + tax, 'treasury.cash');
    this.cumulativeTaxCollected = assertSafeNonNegInt(
      this.cumulativeTaxCollected + tax,
      'cumulativeTaxCollected',
    );
    buyer.inventory[asset] = assertSafeNonNegInt(buyer.inventory[asset] + fillQty, 'buyer.inventory');

    return { notional, tax, buyerPaid };
  }

  getOrderEscrowCount(): number {
    return this.orderEscrows.size;
  }

  verifyConservation(): ConservationReport {
    const errors: string[] = [];
    let totalCash = 0;
    let totalFrozenCash = 0;

    const actualAssets = emptyInventory();
    const frozenAssets = emptyInventory();

    for (const acc of this.accounts.values()) {
      if (!Number.isSafeInteger(acc.cash) || acc.cash < 0) {
        errors.push(`Invalid cash on ${acc.id}: ${acc.cash}`);
      }
      if (!Number.isSafeInteger(acc.frozenCash) || acc.frozenCash < 0) {
        errors.push(`Invalid frozenCash on ${acc.id}: ${acc.frozenCash}`);
      }
      totalCash += acc.cash + acc.frozenCash;
      totalFrozenCash += acc.frozenCash;

      for (const asset of ASSET_IDS) {
        const av = acc.inventory[asset];
        const fr = acc.frozenInventory[asset];
        if (!Number.isSafeInteger(av) || av < 0) {
          errors.push(`Invalid inventory(${asset}) on ${acc.id}: ${av}`);
        }
        if (!Number.isSafeInteger(fr) || fr < 0) {
          errors.push(`Invalid frozenInventory(${asset}) on ${acc.id}: ${fr}`);
        }
        actualAssets[asset] += av + fr;
        frozenAssets[asset] += fr;
      }
    }

    let escrowedBuyCash = 0;
    const escrowedSellAssets = emptyInventory();
    for (const esc of this.orderEscrows.values()) {
      if (esc.side === 'BUY') {
        escrowedBuyCash += esc.frozenAmount;
      } else {
        escrowedSellAssets[esc.asset] += esc.frozenAmount;
      }
    }

    const expectedCash = this.initialTotalCash + this.netMintedCash;
    if (totalCash !== expectedCash) {
      errors.push(`Cash mismatch: actual=${totalCash}, expected=${expectedCash}`);
    }
    if (totalFrozenCash !== escrowedBuyCash) {
      errors.push(`Frozen cash vs escrow mismatch: frozen=${totalFrozenCash}, escrow=${escrowedBuyCash}`);
    }

    const assetsReport = {} as ConservationReport['assets'];
    for (const asset of ASSET_IDS) {
      const expected =
        this.initialInventory[asset] + this.producedInventory[asset] - this.consumedInventory[asset];
      if (actualAssets[asset] !== expected) {
        errors.push(`Asset ${asset} mismatch: actual=${actualAssets[asset]}, expected=${expected}`);
      }
      if (frozenAssets[asset] !== escrowedSellAssets[asset]) {
        errors.push(
          `Frozen asset ${asset} mismatch: frozen=${frozenAssets[asset]}, escrow=${escrowedSellAssets[asset]}`,
        );
      }
      assetsReport[asset] = {
        actual: actualAssets[asset],
        expected,
        frozen: frozenAssets[asset],
        escrowed: escrowedSellAssets[asset],
      };
    }

    return {
      ok: errors.length === 0,
      errors,
      totalCash,
      expectedCash,
      totalFrozenCash,
      escrowedBuyCash,
      assets: assetsReport,
    };
  }
}
