import { useEffect, useRef } from 'react';
import {
  CandlestickData,
  ColorType,
  HistogramData,
  IChartApi,
  ISeriesApi,
  UTCTimestamp,
  createChart,
} from 'lightweight-charts';
import { fmtBpsAsPct, fmtInt } from './format.ts';
import { ASSET_I18N, UI_TEXT, useI18n } from './i18n.ts';
import { useSimSlice } from './useSimStore.ts';

export function MarketChart() {
  const meta = useSimSlice((s) => s.meta);
  const assetSnap = useSimSlice((s) => s.assets[s.meta.selectedAsset]);
  const { lang } = useI18n();
  const t = UI_TEXT[lang].chart;
  const assetLabel = ASSET_I18N[lang][assetSnap.asset];

  const containerRef = useRef<HTMLDivElement | null>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const candleSeriesRef = useRef<ISeriesApi<'Candlestick'> | null>(null);
  const volumeSeriesRef = useRef<ISeriesApi<'Histogram'> | null>(null);
  const syncStateRef = useRef<{ runId: number; asset: string | null; lastTick: number }>({
    runId: -1,
    asset: null,
    lastTick: -1,
  });

  // Initialize chart ONCE
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const chart = createChart(el, {
      layout: {
        background: { type: ColorType.Solid, color: '#0d1117' },
        textColor: '#8b949e',
        fontFamily: "'JetBrains Mono', 'Cascadia Mono', Consolas, monospace",
        fontSize: 11,
      },
      grid: {
        vertLines: { color: '#161e2b' },
        horzLines: { color: '#161e2b' },
      },
      crosshair: {
        vertLine: { color: '#475569', labelBackgroundColor: '#1e293b' },
        horzLine: { color: '#475569', labelBackgroundColor: '#1e293b' },
      },
      rightPriceScale: {
        borderColor: '#1e2736',
      },
      timeScale: {
        borderColor: '#1e2736',
        timeVisible: true,
        secondsVisible: false,
        rightOffset: 4,
        barSpacing: 7,
        minBarSpacing: 3,
      },
      width: el.clientWidth || 640,
      height: el.clientHeight || 360,
    });

    const candleSeries = chart.addCandlestickSeries({
      upColor: '#10b981',
      downColor: '#ef4444',
      borderVisible: false,
      wickUpColor: '#34d399',
      wickDownColor: '#f87171',
    });

    const volumeSeries = chart.addHistogramSeries({
      priceFormat: { type: 'volume' },
      priceScaleId: '',
    });

    volumeSeries.priceScale().applyOptions({
      scaleMargins: {
        top: 0.8,
        bottom: 0,
      },
    });

    chartRef.current = chart;
    candleSeriesRef.current = candleSeries;
    volumeSeriesRef.current = volumeSeries;

    const ro = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const { width, height } = entry.contentRect;
        if (width > 0 && height > 0) {
          chart.applyOptions({ width: Math.floor(width), height: Math.floor(height) });
        }
      }
    });
    ro.observe(el);

    return () => {
      ro.disconnect();
      chart.remove();
      chartRef.current = null;
      candleSeriesRef.current = null;
      volumeSeriesRef.current = null;
    };
  }, []);

  // Sync data: full setData on asset switch or reset, incremental update per simulated bucket otherwise
  useEffect(() => {
    const candleSeries = candleSeriesRef.current;
    const volumeSeries = volumeSeriesRef.current;
    const chart = chartRef.current;
    if (!candleSeries || !volumeSeries || !chart) return;

    const candles = assetSnap.candles;
    if (candles.length === 0) return;

    const prev = syncStateRef.current;
    const needsFullReset =
      prev.runId !== meta.runId ||
      prev.asset !== meta.selectedAsset ||
      prev.lastTick > candles[candles.length - 1].tick;

    if (needsFullReset) {
      const cData: CandlestickData[] = candles.map((c) => ({
        time: c.time as UTCTimestamp,
        open: c.open,
        high: c.high,
        low: c.low,
        close: c.close,
      }));
      const vData: HistogramData[] = candles.map((c) => ({
        time: c.time as UTCTimestamp,
        value: c.volume,
        color: c.close >= c.open ? 'rgba(16, 185, 129, 0.35)' : 'rgba(239, 68, 68, 0.35)',
      }));
      candleSeries.setData(cData);
      volumeSeries.setData(vData);
      if (candles.length >= 30) {
        chart.timeScale().fitContent();
      } else {
        chart.timeScale().applyOptions({ barSpacing: 7 });
        chart.timeScale().scrollToRealTime();
      }

      syncStateRef.current = {
        runId: meta.runId,
        asset: meta.selectedAsset,
        lastTick: candles[candles.length - 1].tick,
      };
      return;
    }

    for (const c of candles) {
      if (c.tick >= prev.lastTick) {
        candleSeries.update({
          time: c.time as UTCTimestamp,
          open: c.open,
          high: c.high,
          low: c.low,
          close: c.close,
        });
        volumeSeries.update({
          time: c.time as UTCTimestamp,
          value: c.volume,
          color: c.close >= c.open ? 'rgba(16, 185, 129, 0.35)' : 'rgba(239, 68, 68, 0.35)',
        });
      }
    }
    prev.lastTick = candles[candles.length - 1].tick;
  }, [assetSnap.candles, meta.runId, meta.selectedAsset]);

  const isUp = (assetSnap.changeBps ?? 0) >= 0;

  return (
    <section className="panel" data-testid="market-chart-panel">
      <div className="panel-header">
        <div className="panel-title">
          <span className="amber">{assetSnap.ticker}</span>
          <span>{assetLabel.name}</span>
          <span className="pill">{assetLabel.category}</span>
        </div>
        <div className="tabular" style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <span style={{ fontSize: 14, fontWeight: 700 }}>{fmtInt(assetSnap.lastPrice, ` ${t.currency}`)}</span>
          <span className={isUp ? 'up' : 'down'}>{fmtBpsAsPct(assetSnap.changeBps, 2, true)}</span>
        </div>
      </div>

      <div className="chart-stats-bar tabular">
        <div className="chart-stat">
          <span className="chart-stat-label">{t.bid}</span>
          <span className="up">{fmtInt(assetSnap.bestBid)}</span>
        </div>
        <div className="chart-stat">
          <span className="chart-stat-label">{t.ask}</span>
          <span className="down">{fmtInt(assetSnap.bestAsk)}</span>
        </div>
        <div className="chart-stat">
          <span className="chart-stat-label">{t.spread}</span>
          <span>{fmtInt(assetSnap.spread)}</span>
        </div>
        <div className="chart-stat">
          <span className="chart-stat-label">{t.high}</span>
          <span>{fmtInt(assetSnap.highPrice)}</span>
        </div>
        <div className="chart-stat">
          <span className="chart-stat-label">{t.low}</span>
          <span>{fmtInt(assetSnap.lowPrice)}</span>
        </div>
        <div className="chart-stat">
          <span className="chart-stat-label">{t.vol}</span>
          <span className="cyan">{fmtInt(assetSnap.totalVolume)}</span>
        </div>
        <div className="chart-stat">
          <span className="chart-stat-label">{t.prodCons}</span>
          <span>
            {fmtInt(assetSnap.producedTotal)} / {fmtInt(assetSnap.consumedTotal)}
          </span>
        </div>
        {assetSnap.liquidityDepleted && <span className="pill pill-bear">{t.illiquid}</span>}
      </div>

      <div className="chart-canvas-wrap" ref={containerRef} />
    </section>
  );
}
