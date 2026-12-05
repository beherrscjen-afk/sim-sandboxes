import { describe, expect, it } from 'vitest';
import { ASSET_IDS, AssetId, SimController } from '../src/engine/index.ts';

describe('500-tick fixed-seed liveness and economic circulation test', () => {
  it('sustains active trading, price discovery, and bounded zero-trade gaps across all 3 assets', () => {
    const sim = new SimController({ seed: 20261205, autoStart: false });
    const zeroTradeStreak: Record<AssetId, number> = { RELIC: 0, CORE: 0, MEDS: 0 };
    const maxZeroTradeGap: Record<AssetId, number> = { RELIC: 0, CORE: 0, MEDS: 0 };
    const priceMin: Record<AssetId, number> = { RELIC: Infinity, CORE: Infinity, MEDS: Infinity };
    const priceMax: Record<AssetId, number> = { RELIC: 0, CORE: 0, MEDS: 0 };

    // Verify inflation is null before CPI_WINDOW_TICKS (50)
    sim.stepTicks(10);
    expect(sim.getSnapshot().macro.inflationRatePct).toBeNull();

    for (let t = 11; t <= 500; t += 1) {
      sim.stepTicks(1, 1000 + t * 100);
      const snap = sim.getSnapshot();

      for (const asset of ASSET_IDS) {
        const assetSnap = snap.assets[asset];
        const latestCandle = assetSnap.candles[assetSnap.candles.length - 1];
        if (latestCandle.volume === 0) {
          zeroTradeStreak[asset] += 1;
          if (zeroTradeStreak[asset] > maxZeroTradeGap[asset]) {
            maxZeroTradeGap[asset] = zeroTradeStreak[asset];
          }
        } else {
          zeroTradeStreak[asset] = 0;
        }
        if (assetSnap.lastPrice < priceMin[asset]) priceMin[asset] = assetSnap.lastPrice;
        if (assetSnap.lastPrice > priceMax[asset]) priceMax[asset] = assetSnap.lastPrice;
      }
    }

    const finalSnap = sim.getSnapshot();
    console.info('[500-tick Liveness Report]', {
      volumes: {
        RELIC: finalSnap.assets.RELIC.totalVolume,
        CORE: finalSnap.assets.CORE.totalVolume,
        MEDS: finalSnap.assets.MEDS.totalVolume,
      },
      priceRanges: {
        RELIC: [priceMin.RELIC, priceMax.RELIC],
        CORE: [priceMin.CORE, priceMax.CORE],
        MEDS: [priceMin.MEDS, priceMax.MEDS],
      },
      maxZeroTradeGap,
      kellyEquity: finalSnap.strategies.kelly.equity,
      aggroEquity: finalSnap.strategies.aggro.equity,
      aggroBankruptcyRatePct: finalSnap.strategies.aggro.bankruptcyRatePct,
      inflationRatePct: finalSnap.macro.inflationRatePct,
      giniCoefficient: finalSnap.macro.giniCoefficient,
    });

    for (const asset of ASSET_IDS) {
      expect(finalSnap.assets[asset].totalVolume).toBeGreaterThan(20);
      expect(priceMax[asset]).toBeGreaterThan(priceMin[asset]);
      expect(maxZeroTradeGap[asset]).toBeLessThanOrEqual(35);
      expect(finalSnap.assets[asset].producedTotal).toBeGreaterThan(0);
      expect(finalSnap.assets[asset].consumedTotal).toBeGreaterThan(0);
    }

    expect(finalSnap.macro.inflationRatePct).not.toBeNull();
    expect(Number.isFinite(finalSnap.macro.inflationRatePct!)).toBe(true);
    expect(finalSnap.macro.cumulativeTaxCollected).toBeGreaterThan(0);
    expect(finalSnap.macro.cumulativeTaxRecycled).toBeGreaterThan(0);
    expect(finalSnap.strategies.kelly.equity).toBeGreaterThan(finalSnap.strategies.aggro.equity);
    expect(sim.verifyConservation().ok).toBe(true);

    sim.destroy();
  });
});
