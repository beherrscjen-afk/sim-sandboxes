import { describe, expect, it } from 'vitest';
import {
  ASSET_IDS,
  MAX_CANDLES,
  MAX_EVENTS,
  MAX_TRADES,
  ShockType,
  SimController,
} from '../src/engine/index.ts';

function assertNoNaNOrInfinity(value: unknown, path = 'root'): void {
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) {
      throw new Error(`Non-finite number at ${path}: ${value}`);
    }
    return;
  }
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i += 1) {
      assertNoNaNOrInfinity(value[i], `${path}[${i}]`);
    }
    return;
  }
  if (value !== null && typeof value === 'object') {
    for (const [k, v] of Object.entries(value)) {
      assertNoNaNOrInfinity(v, `${path}.${k}`);
    }
  }
}

const SEEDS = [101, 2026, 99999];
const SHOCKS: readonly ShockType[] = ['QE_MINT', 'DROP_HALVE', 'TAX_DOUBLE', 'PANIC_RUMOR'];

describe('10,000-tick multi-seed stress test with stacked shocks & lifecycle cleanup', () => {
  it.each(SEEDS)(
    'maintains exact ledger conservation, zero NaN/negative values, and bounded buffers (seed=%i)',
    (seed) => {
      const sim = new SimController({ seed, autoStart: false });
      const subscriber = () => {};
      const unsub = sim.subscribe(subscriber);

      const shockCounts: Record<ShockType, number> = {
        QE_MINT: 0,
        DROP_HALVE: 0,
        TAX_DOUBLE: 0,
        PANIC_RUMOR: 0,
      };
      let maxObservedTaxBps = 0;
      let maxZeroTradeGap = 0;
      const streak = { RELIC: 0, CORE: 0, MEDS: 0 };

      for (let t = 1; t <= 10_000; t += 1) {
        // Trigger overlapping macro shocks periodically across the entire 10k run
        if (t % 120 === 20) {
          const shock = SHOCKS[(t / 120 + seed) % SHOCKS.length | 0];
          sim.dispatchCommand({ type: 'TRIGGER_SHOCK', shock, source: 'USER' });
          shockCounts[shock] += 1;
        }
        // Double-stack shocks at multiple stress checkpoints
        if (t === 1500 || t === 4500 || t === 7500) {
          for (const shock of SHOCKS) {
            sim.dispatchCommand({ type: 'TRIGGER_SHOCK', shock, source: 'USER' });
            sim.dispatchCommand({ type: 'TRIGGER_SHOCK', shock, source: 'USER' });
            shockCounts[shock] += 2;
          }
        }

        // Exercise player limit/market/cancel commands during run
        if (t % 250 === 50) {
          const snap = sim.getSnapshot();
          const ref = snap.assets.CORE.lastPrice;
          sim.dispatchCommand({
            type: 'PLACE_ORDER',
            asset: 'CORE',
            side: 'BUY',
            orderType: 'LIMIT',
            price: Math.max(5, Math.floor(ref * 0.96)),
            qty: 1,
          });
        }
        if (t % 250 === 120) {
          const open = sim.getSnapshot().player.openOrders;
          if (open.length > 0) {
            sim.dispatchCommand({
              type: 'CANCEL_ORDER',
              asset: open[0].asset,
              orderId: open[0].orderId,
            });
          }
        }

        sim.stepTicks(1, 5000 + t * 100);
        const snap = sim.getSnapshot();

        if (snap.macro.taxRateBps > maxObservedTaxBps) {
          maxObservedTaxBps = snap.macro.taxRateBps;
        }

        for (const asset of ASSET_IDS) {
          const lastCandle = snap.assets[asset].candles[snap.assets[asset].candles.length - 1];
          if (lastCandle.volume === 0) {
            streak[asset] += 1;
            if (streak[asset] > maxZeroTradeGap) maxZeroTradeGap = streak[asset];
          } else {
            streak[asset] = 0;
          }
        }

        // Periodic strict invariant assertions
        if (t % 1000 === 0) {
          const report = sim.verifyConservation();
          expect(report.errors).toEqual([]);
          expect(report.ok).toBe(true);
          assertNoNaNOrInfinity(snap, `seed=${seed}.tick=${t}`);

          expect(snap.macro.taxRateBps).toBeGreaterThanOrEqual(0);
          expect(snap.macro.taxRateBps).toBeLessThan(10_000);
          expect(snap.macro.effectiveDropRatePct).toBeGreaterThanOrEqual(0);
          expect(snap.macro.effectiveDropRatePct).toBeLessThanOrEqual(100);
          if (snap.macro.giniCoefficient !== null) {
            expect(snap.macro.giniCoefficient).toBeGreaterThanOrEqual(0);
            expect(snap.macro.giniCoefficient).toBeLessThanOrEqual(1);
          }

          expect(snap.events.length).toBeLessThanOrEqual(MAX_EVENTS);
          expect(snap.strategies.history.length).toBeLessThanOrEqual(240);
          for (const asset of ASSET_IDS) {
            expect(snap.assets[asset].candles.length).toBeLessThanOrEqual(MAX_CANDLES);
            expect(snap.assets[asset].recentTrades.length).toBeLessThanOrEqual(MAX_TRADES);
            expect(snap.assets[asset].lastPrice).toBeGreaterThan(0);
          }
        }
      }

      const finalReport = sim.verifyConservation();
      expect(finalReport.errors).toEqual([]);
      expect(finalReport.ok).toBe(true);

      const finalSnap = sim.getSnapshot();
      assertNoNaNOrInfinity(finalSnap, `seed=${seed}.final`);

      console.info(`[10k Stress Seed ${seed}]`, {
        totalMoneySupply: finalSnap.macro.totalMoneySupply,
        netMintedCash: finalSnap.macro.netMintedCash,
        taxCollected: finalSnap.macro.cumulativeTaxCollected,
        taxRecycled: finalSnap.macro.cumulativeTaxRecycled,
        maxObservedTaxBps,
        maxZeroTradeGap,
        liquidityStatus: finalSnap.macro.liquidityStatus,
        kellyEquity: finalSnap.strategies.kelly.equity,
        kellyMaxDDPct: finalSnap.strategies.kelly.maxDrawdownPct,
        kellyBankruptRatePct: finalSnap.strategies.kelly.bankruptcyRatePct,
        aggroEquity: finalSnap.strategies.aggro.equity,
        aggroMaxDDPct: finalSnap.strategies.aggro.maxDrawdownPct,
        aggroBankruptRatePct: finalSnap.strategies.aggro.bankruptcyRatePct,
        volumes: {
          RELIC: finalSnap.assets.RELIC.totalVolume,
          CORE: finalSnap.assets.CORE.totalVolume,
          MEDS: finalSnap.assets.MEDS.totalVolume,
        },
        shockCounts,
      });

      // Verify start/reset/unsubscribe/destroy timer & subscriber cleanup
      sim.start();
      expect(sim.getActiveTimerCount()).toBe(1);
      sim.reset(seed + 1);
      expect(sim.verifyConservation().ok).toBe(true);
      sim.stop();
      expect(sim.getActiveTimerCount()).toBe(0);
      unsub();
      expect(sim.getSubscriberCount()).toBe(0);
      sim.destroy();
      expect(sim.getActiveTimerCount()).toBe(0);
      expect(sim.getSubscriberCount()).toBe(0);
    },
    30_000,
  );
});
