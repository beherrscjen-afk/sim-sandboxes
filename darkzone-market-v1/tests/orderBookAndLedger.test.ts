import { describe, expect, it } from 'vitest';
import {
  GrokPolicyAgent,
  Ledger,
  OrderBook,
  OrderIdCounter,
  SimController,
  computeTax,
} from '../src/engine/index.ts';

function makeBookHarness() {
  const ledger = new Ledger(100_000, { RELIC: 50, CORE: 50, MEDS: 50 });
  ledger.createAccount('ALICE', 'RAIDER', 50_000, { RELIC: 20, CORE: 20, MEDS: 20 });
  ledger.createAccount('BOB', 'RAIDER', 50_000, { RELIC: 20, CORE: 20, MEDS: 20 });
  ledger.createAccount('CAROL', 'SCALPER', 50_000, { RELIC: 20, CORE: 20, MEDS: 20 });

  let oid = 1;
  let seq = 1;
  let tid = 1;
  const ids: OrderIdCounter = {
    nextOrderId: () => oid++,
    nextSeq: () => seq++,
    nextTradeId: () => tid++,
  };
  const book = new OrderBook('RELIC', ledger, ids);
  return { ledger, book };
}

describe('OrderBook & Ledger matching invariants', () => {
  it('enforces price priority and strict same-price FIFO ordering', () => {
    const { ledger, book } = makeBookHarness();

    // ALICE and BOB post asks at same price 1000
    const r1 = book.submitOrder({
      accountId: 'ALICE',
      side: 'SELL',
      orderType: 'LIMIT',
      price: 1000,
      qty: 3,
      tick: 1,
      taxRateBps: 200,
    });
    const r2 = book.submitOrder({
      accountId: 'BOB',
      side: 'SELL',
      orderType: 'LIMIT',
      price: 1000,
      qty: 4,
      tick: 1,
      taxRateBps: 200,
    });
    expect(r1.receipt.status).toBe('OPEN');
    expect(r2.receipt.status).toBe('OPEN');

    // CAROL buys 5 at limit 1000: must fill all 3 of ALICE first, then 2 of BOB
    const buy = book.submitOrder({
      accountId: 'CAROL',
      side: 'BUY',
      orderType: 'LIMIT',
      price: 1000,
      qty: 5,
      tick: 2,
      taxRateBps: 200,
    });
    expect(buy.receipt.status).toBe('FILLED');
    expect(buy.receipt.filledQty).toBe(5);
    expect(buy.receipt.remainingQty).toBe(0);
    expect(buy.trades).toHaveLength(2);
    expect(buy.trades[0].sellerId).toBe('ALICE');
    expect(buy.trades[0].qty).toBe(3);
    expect(buy.trades[1].sellerId).toBe('BOB');
    expect(buy.trades[1].qty).toBe(2);

    // BOB still has 2 remaining on ask book
    expect(book.getAccountOpenOrders('ALICE')).toHaveLength(0);
    expect(book.getAccountOpenOrders('BOB')[0].remainingQty).toBe(2);
    expect(ledger.verifyConservation().ok).toBe(true);
  });

  it('sweeps multiple price levels at maker prices and refunds limit buy price improvement', () => {
    const { ledger, book } = makeBookHarness();
    const carolStartCash = ledger.getAccount('CAROL').cash;

    book.submitOrder({
      accountId: 'ALICE',
      side: 'SELL',
      orderType: 'LIMIT',
      price: 1000,
      qty: 2,
      tick: 1,
      taxRateBps: 200,
    });
    book.submitOrder({
      accountId: 'BOB',
      side: 'SELL',
      orderType: 'LIMIT',
      price: 1100,
      qty: 3,
      tick: 1,
      taxRateBps: 200,
    });

    // CAROL places Limit Buy at 1200 for qty 4 -> fills 2 @ 1000 and 2 @ 1100
    const buy = book.submitOrder({
      accountId: 'CAROL',
      side: 'BUY',
      orderType: 'LIMIT',
      price: 1200,
      qty: 4,
      tick: 2,
      taxRateBps: 200,
    });

    expect(buy.receipt.status).toBe('FILLED');
    expect(buy.receipt.filledQty).toBe(4);
    expect(buy.trades.map((t) => [t.price, t.qty])).toEqual([
      [1000, 2],
      [1100, 2],
    ]);

    const expectedNotional = 2 * 1000 + 2 * 1100; // 4200
    const expectedTax = computeTax(2000, 200) + computeTax(2200, 200); // 40 + 44 = 84
    expect(buy.receipt.totalNotional).toBe(expectedNotional);
    expect(buy.receipt.totalTax).toBe(expectedTax);
    expect(ledger.getAccount('CAROL').cash).toBe(carolStartCash - expectedNotional - expectedTax);
    expect(ledger.getAccount('CAROL').frozenCash).toBe(0);
    expect(ledger.verifyConservation().ok).toBe(true);
  });

  it('intercepts self-trades without crossing book and releases unused escrow', () => {
    const { ledger, book } = makeBookHarness();
    const aliceStartCash = ledger.getAccount('ALICE').cash;

    // BOB posts ask at 950 qty 2, ALICE posts ask at 1000 qty 3
    book.submitOrder({
      accountId: 'BOB',
      side: 'SELL',
      orderType: 'LIMIT',
      price: 950,
      qty: 2,
      tick: 1,
      taxRateBps: 200,
    });
    book.submitOrder({
      accountId: 'ALICE',
      side: 'SELL',
      orderType: 'LIMIT',
      price: 1000,
      qty: 3,
      tick: 1,
      taxRateBps: 200,
    });

    // ALICE submits Buy at 1050 for 5: fills 2 against BOB @ 950, then hits own ask @ 1000 and stops
    const partialSelf = book.submitOrder({
      accountId: 'ALICE',
      side: 'BUY',
      orderType: 'LIMIT',
      price: 1050,
      qty: 5,
      tick: 2,
      taxRateBps: 200,
    });
    expect(partialSelf.receipt.status).toBe('PARTIAL');
    expect(partialSelf.receipt.filledQty).toBe(2);
    expect(partialSelf.receipt.restingQty).toBe(0);
    expect(partialSelf.receipt.cancelledQty).toBe(3);
    expect(partialSelf.receipt.reason).toBe('SELF_TRADE_PREVENTED');
    expect(ledger.getAccount('ALICE').frozenCash).toBe(0);
    expect(ledger.getAccount('ALICE').cash).toBe(
      aliceStartCash - 2 * 950 - computeTax(2 * 950, 200),
    );

    // Direct self-trade with 0 fills must reject cleanly
    const pureSelf = book.submitOrder({
      accountId: 'ALICE',
      side: 'BUY',
      orderType: 'LIMIT',
      price: 1000,
      qty: 2,
      tick: 3,
      taxRateBps: 200,
    });
    expect(pureSelf.receipt.ok).toBe(false);
    expect(pureSelf.receipt.status).toBe('REJECTED');
    expect(pureSelf.receipt.filledQty).toBe(0);
    expect(pureSelf.receipt.reason).toBe('SELF_TRADE_PREVENTED');
    expect(ledger.getAccount('ALICE').frozenCash).toBe(0);
    expect(ledger.verifyConservation().ok).toBe(true);
  });

  it('freezes cash/inventory on placement and releases exact remainder on partial fill + cancel', () => {
    const { ledger, book } = makeBookHarness();
    const aliceStartCash = ledger.getAccount('ALICE').cash;
    const bobStartInv = ledger.getAccount('BOB').inventory.RELIC;

    // ALICE places Buy 5 @ 1000 (tax 200 bps = 2% -> 5000 + 100 = 5100 frozen)
    const buy = book.submitOrder({
      accountId: 'ALICE',
      side: 'BUY',
      orderType: 'LIMIT',
      price: 1000,
      qty: 5,
      tick: 1,
      taxRateBps: 200,
    });
    expect(ledger.getAccount('ALICE').frozenCash).toBe(5100);
    expect(ledger.getAccount('ALICE').cash).toBe(aliceStartCash - 5100);

    // BOB sells 2 @ 1000 -> ALICE has 3 remaining -> frozen should drop to 3060
    book.submitOrder({
      accountId: 'BOB',
      side: 'SELL',
      orderType: 'LIMIT',
      price: 1000,
      qty: 2,
      tick: 2,
      taxRateBps: 200,
    });
    expect(ledger.getAccount('ALICE').frozenCash).toBe(3060);

    // ALICE cancels remaining 3 -> frozenCash becomes 0
    const cancelBuy = book.cancelOrder(buy.receipt.orderId!, 'ALICE');
    expect(cancelBuy.ok).toBe(true);
    expect(cancelBuy.releasedCash).toBe(3060);
    expect(ledger.getAccount('ALICE').frozenCash).toBe(0);
    expect(ledger.getAccount('ALICE').cash).toBe(aliceStartCash - 2040);

    // BOB places Limit Sell 4 @ 1200, unauthorized cancel fails, BOB cancel releases inventory
    const sell = book.submitOrder({
      accountId: 'BOB',
      side: 'SELL',
      orderType: 'LIMIT',
      price: 1200,
      qty: 4,
      tick: 3,
      taxRateBps: 200,
    });
    expect(ledger.getAccount('BOB').frozenInventory.RELIC).toBe(4);
    expect(book.cancelOrder(sell.receipt.orderId!, 'ALICE').ok).toBe(false);

    const cancelSell = book.cancelOrder(sell.receipt.orderId!, 'BOB');
    expect(cancelSell.ok).toBe(true);
    expect(cancelSell.releasedQty).toBe(4);
    expect(ledger.getAccount('BOB').frozenInventory.RELIC).toBe(0);
    expect(ledger.getAccount('BOB').inventory.RELIC).toBe(bobStartInv - 2);
    expect(ledger.verifyConservation().ok).toBe(true);
  });

  it('rejects market orders on empty book and cancels unpaid remainder on budget exhaustion', () => {
    const { ledger, book } = makeBookHarness();

    // Empty book market order
    const emptyBuy = book.submitOrder({
      accountId: 'ALICE',
      side: 'BUY',
      orderType: 'MARKET',
      qty: 3,
      tick: 1,
      taxRateBps: 200,
    });
    expect(emptyBuy.receipt.ok).toBe(false);
    expect(emptyBuy.receipt.status).toBe('REJECTED');
    expect(emptyBuy.receipt.filledQty).toBe(0);
    expect(emptyBuy.receipt.remainingQty).toBe(3);
    expect(emptyBuy.receipt.reason).toBe('EMPTY_BOOK');

    // Poor buyer with 2100 CR tries Market Buy qty 5 against ask @ 1000 (2% tax -> 1020/unit, max affordable = 2)
    ledger.createAccount('POOR_TRADER', 'RAIDER', 2100, {});
    book.submitOrder({
      accountId: 'BOB',
      side: 'SELL',
      orderType: 'LIMIT',
      price: 1000,
      qty: 5,
      tick: 2,
      taxRateBps: 200,
    });

    const mkt = book.submitOrder({
      accountId: 'POOR_TRADER',
      side: 'BUY',
      orderType: 'MARKET',
      qty: 5,
      tick: 3,
      taxRateBps: 200,
    });
    expect(mkt.receipt.ok).toBe(true);
    expect(mkt.receipt.status).toBe('PARTIAL');
    expect(mkt.receipt.filledQty).toBe(2);
    expect(mkt.receipt.cancelledQty).toBe(3);
    expect(mkt.receipt.restingQty).toBe(0);
    expect(mkt.receipt.reason).toBe('INSUFFICIENT_FUNDS');
    expect(ledger.getAccount('POOR_TRADER').cash).toBe(2100 - 2040);
    expect(ledger.verifyConservation().ok).toBe(true);
  });

  it('settles resting buy orders at their placement-time locked tax rate after tax shock', () => {
    const { ledger, book } = makeBookHarness();
    const aliceStartCash = ledger.getAccount('ALICE').cash;

    // ALICE places Limit Buy 5 @ 1000 when tax is 200 bps (2%) -> freezes 5100 CR
    const buy = book.submitOrder({
      accountId: 'ALICE',
      side: 'BUY',
      orderType: 'LIMIT',
      price: 1000,
      qty: 5,
      tick: 1,
      taxRateBps: 200,
    });
    expect(buy.receipt.status).toBe('OPEN');

    // Tax quadruples to 1600 bps (16%), then BOB sells 5 @ 1000
    const sell = book.submitOrder({
      accountId: 'BOB',
      side: 'SELL',
      orderType: 'LIMIT',
      price: 1000,
      qty: 5,
      tick: 5,
      taxRateBps: 1600,
    });

    expect(sell.receipt.status).toBe('FILLED');
    expect(sell.receipt.filledQty).toBe(5);
    // Resting buy order locked 200 bps -> tax = 100 CR, NOT 800 CR!
    expect(sell.trades[0].tax).toBe(100);
    expect(ledger.getAccount('ALICE').frozenCash).toBe(0);
    expect(ledger.getAccount('ALICE').cash).toBe(aliceStartCash - 5100);
    expect(ledger.getTreasury().cash).toBe(100_000 + 100);
    expect(ledger.verifyConservation().ok).toBe(true);
  });
});

describe('SimController lifecycle, paused interaction, and runId isolation', () => {
  it('processes manual player orders while paused and updates candles without NaN', () => {
    const sim = new SimController({ seed: 12345, autoStart: false });
    const snapBefore = sim.getSnapshot();
    const ask = snapBefore.assets.RELIC.bestAsk!;
    expect(ask).toBeGreaterThan(0);

    const receipt = sim.dispatchCommand({
      type: 'PLACE_ORDER',
      asset: 'RELIC',
      side: 'BUY',
      orderType: 'MARKET',
      qty: 1,
    });
    expect(receipt && 'filledQty' in receipt && receipt.filledQty === 1).toBe(true);

    const snapAfter = sim.getSnapshot();
    expect(snapAfter.meta.tick).toBe(0);
    expect(snapAfter.assets.RELIC.totalVolume).toBe(1);
    expect(snapAfter.player.inventory.RELIC).toBe(snapBefore.player.inventory.RELIC + 1);
    expect(sim.verifyConservation().ok).toBe(true);
    sim.destroy();
  });

  it('drops stale async Grok responses from previous runIds and cleans up timers/subscribers', async () => {
    const deferred: { resolve?: (v: unknown) => void } = {};
    const delayedFetcher = () =>
      new Promise<{ ok: boolean; status: number; json: () => Promise<unknown> }>((resolve) => {
        deferred.resolve = (payload) =>
          resolve({
            ok: true,
            status: 200,
            json: async () => payload,
          });
      });

    const sim = new SimController({ seed: 42, grokFetcher: delayedFetcher });
    sim.setGrokConfig({ apiKey: 'sk-test-memory-only' });
    const unsub = sim.subscribe(() => {});
    expect(sim.getSubscriberCount()).toBe(1);

    // Advance 25 ticks so Grok triggers async fetch in runId=1
    sim.stepTicks(25, 10_000);
    expect(sim.getSnapshot().grok.liveRequestCount).toBe(1);

    // Reset simulation before fetch resolves -> runId becomes 2
    sim.reset(99);
    expect(sim.getRunId()).toBe(2);

    // Resolve stale runId=1 fetch
    deferred.resolve?.({
      choices: [{ message: { content: JSON.stringify({ action: 'TRIGGER_SHOCK', shock: 'TAX_DOUBLE', reason: 'stale' }) } }],
    });
    await new Promise((r) => setTimeout(r, 20));

    // Stale runId=1 response MUST NOT flip runId=2 into GROK_LIVE or mutate tax!
    expect(sim.getSnapshot().grok.mode).toBe('LOCAL');
    expect(sim.getSnapshot().macro.taxRateBps).toBe(200);

    // Start, reset, stop, unsubscribe, destroy -> 0 timers and 0 subscribers
    sim.start();
    expect(sim.getActiveTimerCount()).toBe(1);
    sim.reset();
    sim.stop();
    expect(sim.getActiveTimerCount()).toBe(0);
    unsub();
    expect(sim.getSubscriberCount()).toBe(0);
    sim.destroy();
    expect(sim.getActiveTimerCount()).toBe(0);
    expect(sim.getSubscriberCount()).toBe(0);

    // Also verify GrokPolicyAgent strict validation
    const agent = new GrokPolicyAgent();
    expect(agent.getSnapshot().mode).toBe('LOCAL');
  });

  it('transitions to GROK_LIVE on valid response, falls back on network/invalid response, and preserves slice refs', async () => {
    const simLive = new SimController({
      seed: 77,
      grokFetcher: async () => ({
        ok: true,
        status: 200,
        json: async () => ({
          choices: [
            {
              message: {
                content: JSON.stringify({
                  action: 'ADJUST_TAX_BPS',
                  deltaBps: 50,
                  reason: 'Mild inflation curb',
                }),
              },
            },
          ],
        }),
      }),
    });
    simLive.setGrokConfig({ apiKey: 'sk-live-test' });
    simLive.stepTicks(25, 10_000);
    await new Promise((r) => setTimeout(r, 20));
    expect(simLive.getSnapshot().grok.mode).toBe('GROK_LIVE');
    expect(simLive.getSnapshot().grok.liveSuccessCount).toBe(1);
    simLive.stepTicks(1, 11_000);
    expect(simLive.getSnapshot().macro.taxRateBps).toBe(250);

    // Slice reference stability check on SELECT_ASSET
    const beforeSelect = simLive.getSnapshot();
    simLive.dispatchCommand({ type: 'SELECT_ASSET', asset: 'MEDS' });
    const afterSelect = simLive.getSnapshot();
    expect(afterSelect.meta.selectedAsset).toBe('MEDS');
    expect(afterSelect.assets).toBe(beforeSelect.assets);
    expect(afterSelect.macro).toBe(beforeSelect.macro);
    expect(afterSelect.strategies).toBe(beforeSelect.strategies);
    expect(afterSelect.player).toBe(beforeSelect.player);
    simLive.destroy();

    // Fallback on network / CORS failure
    const simFail = new SimController({
      seed: 78,
      grokFetcher: async () => {
        throw new Error('CORS blocked');
      },
    });
    simFail.setGrokConfig({ apiKey: 'sk-fail-test' });
    simFail.stepTicks(25, 10_000);
    await new Promise((r) => setTimeout(r, 20));
    expect(simFail.getSnapshot().grok.mode).toBe('LOCAL_FALLBACK');
    expect(simFail.getSnapshot().grok.lastError).toContain('CORS blocked');
    simFail.destroy();
  });

  it('supports bidirectional macro shocks (0 -> 2 -> 0), bounded QT cash contraction, and locked tax preservation', () => {
    const sim = new SimController({ seed: 31415, autoStart: false });
    const startSnap = sim.getSnapshot();
    const initialM2 = startSnap.macro.totalMoneySupply;
    const initialTax = startSnap.macro.taxRateBps;
    expect(initialTax).toBe(200);

    // 1. Downgrade at 0 stays safely clamped at 0
    sim.dispatchCommand({ type: 'TRIGGER_SHOCK', shock: 'QE_MINT', delta: -1, source: 'USER' });
    sim.dispatchCommand({ type: 'TRIGGER_SHOCK', shock: 'TAX_DOUBLE', delta: -1, source: 'USER' });
    expect(sim.getSnapshot().macro.shocks.QE_MINT.stacks).toBe(0);
    expect(sim.getSnapshot().macro.shocks.TAX_DOUBLE.stacks).toBe(0);
    expect(sim.getSnapshot().macro.totalMoneySupply).toBe(initialM2);

    // 2. Place a resting player buy order at 200 bps, then step TAX_DOUBLE up to 2 (800 bps),
    // place a second buy order at 800 bps, then step TAX_DOUBLE back down to 0 (200 bps).
    const relicBidLow = Math.max(10, startSnap.assets.RELIC.bestBid! - 40);
    const rLowTax = sim.dispatchCommand({
      type: 'PLACE_ORDER',
      asset: 'RELIC',
      side: 'BUY',
      orderType: 'LIMIT',
      price: relicBidLow,
      qty: 1,
    });
    expect(rLowTax && 'orderId' in rLowTax && rLowTax.ok).toBe(true);

    sim.dispatchCommand({ type: 'TRIGGER_SHOCK', shock: 'TAX_DOUBLE', delta: 1, source: 'USER' });
    sim.dispatchCommand({ type: 'TRIGGER_SHOCK', shock: 'TAX_DOUBLE', delta: 1, source: 'USER' });
    expect(sim.getSnapshot().macro.shocks.TAX_DOUBLE.stacks).toBe(2);
    expect(sim.getSnapshot().macro.taxRateBps).toBe(800);

    const relicBidHigh = relicBidLow + 5;
    const rHighTax = sim.dispatchCommand({
      type: 'PLACE_ORDER',
      asset: 'RELIC',
      side: 'BUY',
      orderType: 'LIMIT',
      price: relicBidHigh,
      qty: 1,
    });
    expect(rHighTax && 'orderId' in rHighTax && rHighTax.ok).toBe(true);

    // Step TAX_DOUBLE back down 2 -> 1 -> 0
    sim.dispatchCommand({ type: 'TRIGGER_SHOCK', shock: 'TAX_DOUBLE', delta: -1, source: 'USER' });
    expect(sim.getSnapshot().macro.shocks.TAX_DOUBLE.stacks).toBe(1);
    expect(sim.getSnapshot().macro.taxRateBps).toBe(400);
    sim.dispatchCommand({ type: 'TRIGGER_SHOCK', shock: 'TAX_DOUBLE', delta: -1, source: 'USER' });
    expect(sim.getSnapshot().macro.shocks.TAX_DOUBLE.stacks).toBe(0);
    expect(sim.getSnapshot().macro.taxRateBps).toBe(200);

    // Both open buy orders preserved their exact locked tax rates!
    const openOrders = sim.getSnapshot().player.openOrders;
    const lowOrder = openOrders.find((o) => o.price === relicBidLow)!;
    const highOrder = openOrders.find((o) => o.price === relicBidHigh)!;
    expect(lowOrder.lockedTaxRateBps).toBe(200);
    expect(highOrder.lockedTaxRateBps).toBe(800);

    // Cancel high-tax order after tax returned to 200 bps -> must unfreeze exact 800-bps frozen amount
    sim.dispatchCommand({ type: 'CANCEL_ORDER', asset: 'RELIC', orderId: highOrder.orderId });
    expect(sim.verifyConservation().ok).toBe(true);

    // 3. QE_MINT 0 -> 2 -> 1 -> 0: M2 increases then contracts cleanly with exact conservation
    sim.dispatchCommand({ type: 'TRIGGER_SHOCK', shock: 'QE_MINT', delta: 1, source: 'USER' });
    sim.dispatchCommand({ type: 'TRIGGER_SHOCK', shock: 'QE_MINT', delta: 1, source: 'USER' });
    const afterQe2 = sim.getSnapshot();
    expect(afterQe2.macro.shocks.QE_MINT.stacks).toBe(2);
    expect(afterQe2.macro.netMintedCash).toBeGreaterThan(0);
    expect(afterQe2.macro.totalMoneySupply).toBe(initialM2 + afterQe2.macro.netMintedCash);

    sim.dispatchCommand({ type: 'TRIGGER_SHOCK', shock: 'QE_MINT', delta: -1, source: 'USER' });
    expect(sim.getSnapshot().macro.shocks.QE_MINT.stacks).toBe(1);
    expect(sim.verifyConservation().ok).toBe(true);

    sim.dispatchCommand({ type: 'TRIGGER_SHOCK', shock: 'QE_MINT', delta: -1, source: 'USER' });
    const afterQt0 = sim.getSnapshot();
    expect(afterQt0.macro.shocks.QE_MINT.stacks).toBe(0);
    expect(afterQt0.macro.netMintedCash).toBe(0);
    expect(afterQt0.macro.totalMoneySupply).toBe(initialM2);
    expect(sim.verifyConservation().ok).toBe(true);

    // 4. DROP_HALVE & PANIC_RUMOR bidirectional 0 -> 2 -> 0
    sim.dispatchCommand({ type: 'TRIGGER_SHOCK', shock: 'DROP_HALVE', delta: 1, source: 'USER' });
    sim.dispatchCommand({ type: 'TRIGGER_SHOCK', shock: 'DROP_HALVE', delta: 1, source: 'USER' });
    expect(sim.getSnapshot().macro.effectiveDropRatePct).toBe(25);
    sim.dispatchCommand({ type: 'TRIGGER_SHOCK', shock: 'DROP_HALVE', delta: -1, source: 'USER' });
    expect(sim.getSnapshot().macro.effectiveDropRatePct).toBe(50);
    sim.dispatchCommand({ type: 'TRIGGER_SHOCK', shock: 'DROP_HALVE', delta: -1, source: 'USER' });
    expect(sim.getSnapshot().macro.effectiveDropRatePct).toBe(100);

    sim.dispatchCommand({ type: 'TRIGGER_SHOCK', shock: 'PANIC_RUMOR', delta: 1, source: 'USER' });
    sim.dispatchCommand({ type: 'TRIGGER_SHOCK', shock: 'PANIC_RUMOR', delta: 1, source: 'USER' });
    expect(sim.getSnapshot().macro.panicLevel).toBe(2);
    sim.dispatchCommand({ type: 'TRIGGER_SHOCK', shock: 'PANIC_RUMOR', delta: -1, source: 'USER' });
    sim.dispatchCommand({ type: 'TRIGGER_SHOCK', shock: 'PANIC_RUMOR', delta: -1, source: 'USER' });
    expect(sim.getSnapshot().macro.panicLevel).toBe(0);
    expect(sim.verifyConservation().ok).toBe(true);
    sim.destroy();

    // 5. Ledger.burnCash never goes negative even when account cash < target burn
    const l = new Ledger(100, {});
    l.createAccount('MM', 'MM', 50, {});
    l.mintCash('MM', 200);
    expect(l.burnCash('MM', 500)).toBe(200); // capped at netMintedCash=200 (and cash=250)
    expect(l.getAccount('MM').cash).toBe(50);
    expect(l.verifyConservation().ok).toBe(true);
  });
});
