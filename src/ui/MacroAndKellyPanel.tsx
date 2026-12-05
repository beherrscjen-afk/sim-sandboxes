import { StrategyPoint } from '../engine/index.ts';
import { fmtBpsAsPct, fmtInt, fmtNum, fmtPct } from './format.ts';
import { UI_TEXT, useI18n } from './i18n.ts';
import { useSimSlice } from './useSimStore.ts';

function KellyEquitySvg({ history }: { history: readonly StrategyPoint[] }) {
  const width = 360;
  const height = 88;
  const padX = 6;
  const padY = 6;

  if (history.length === 0) {
    return null;
  }

  const allVals = history.flatMap((p) => [p.kellyEquity, p.aggroEquity]);
  const minVal = Math.min(...allVals);
  const maxVal = Math.max(...allVals, minVal + 1);

  const toX = (idx: number) =>
    history.length <= 1
      ? padX
      : padX + (idx / (history.length - 1)) * (width - padX * 2);
  const toY = (val: number) =>
    height - padY - ((val - minVal) / (maxVal - minVal)) * (height - padY * 2);

  const kellyPts = history.map((p, idx) => `${toX(idx).toFixed(1)},${toY(p.kellyEquity).toFixed(1)}`).join(' ');
  const aggroPts = history.map((p, idx) => `${toX(idx).toFixed(1)},${toY(p.aggroEquity).toFixed(1)}`).join(' ');

  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      style={{ width: '100%', height: '100%', display: 'block', background: '#090d13', border: '1px solid #1e2736' }}
      preserveAspectRatio="none"
    >
      <line x1={padX} y1={height / 2} x2={width - padX} y2={height / 2} stroke="#1a2230" strokeDasharray="3 3" />
      <polyline fill="none" stroke="#ef4444" strokeWidth="1.6" points={aggroPts} />
      <polyline fill="none" stroke="#10b981" strokeWidth="1.8" points={kellyPts} />
    </svg>
  );
}

export function MacroAndKellyPanel() {
  const macro = useSimSlice((s) => s.macro);
  const strategies = useSimSlice((s) => s.strategies);
  const { lang } = useI18n();
  const t = UI_TEXT[lang].macro;

  const liqClass =
    macro.liquidityStatus === 'HEALTHY'
      ? 'pill pill-bull'
      : macro.liquidityStatus === 'EXHAUSTED'
        ? 'pill pill-bear'
        : 'pill pill-amber';

  return (
    <section className="panel" data-testid="macro-kelly-panel">
      <div className="panel-header">
        <span className="panel-title">{t.title}</span>
        <span className={liqClass} data-testid="liquidity-status-badge">
          {t.liquidity[macro.liquidityStatus]}
        </span>
      </div>

      <div className="macro-kelly-body">
        <div className="kpi-grid tabular">
          <div className="kpi-card">
            <span className="kpi-label">{t.m2}</span>
            <span className="kpi-value">{fmtInt(macro.totalMoneySupply)}</span>
            <span className="kpi-sub">
              {t.netMint} +{fmtInt(macro.netMintedCash)}
            </span>
          </div>

          <div className="kpi-card">
            <span className="kpi-label">{t.cpiInfl}</span>
            <span
              className={`kpi-value ${
                macro.inflationRatePct === null
                  ? ''
                  : macro.inflationRatePct >= 0
                    ? 'amber'
                    : 'cyan'
              }`}
            >
              {fmtPct(macro.inflationRatePct, 2, true)}
            </span>
            <span className="kpi-sub">
              {t.cpiIdx} {fmtInt(macro.cpiIndex)}
            </span>
          </div>

          <div className="kpi-card">
            <span className="kpi-label">{t.tradeTax}</span>
            <span className="kpi-value amber">{fmtBpsAsPct(macro.taxRateBps, 2)}</span>
            <span className="kpi-sub">
              {t.recycled} {fmtInt(macro.cumulativeTaxRecycled)}
            </span>
          </div>

          <div className="kpi-card">
            <span className="kpi-label">{t.gini}</span>
            <span className="kpi-value">{fmtNum(macro.giniCoefficient, 3)}</span>
            <span className="kpi-sub">
              {t.dropRate} {fmtPct(macro.effectiveDropRatePct, 1)}
            </span>
          </div>

          <div className="kpi-card">
            <span className="kpi-label">{t.treasuryCash}</span>
            <span className="kpi-value">{fmtInt(macro.treasuryCash)}</span>
            <span className="kpi-sub">
              {t.taxCollected} {fmtInt(macro.cumulativeTaxCollected)}
            </span>
          </div>

          <div className="kpi-card">
            <span className="kpi-label">{t.reserveStock}</span>
            <span className="kpi-value" style={{ fontSize: 10.5, whiteSpace: 'nowrap' }}>
              {macro.treasuryInventory.RELIC}
              {t.stockShort.R}/{macro.treasuryInventory.CORE}
              {t.stockShort.C}/{macro.treasuryInventory.MEDS}
              {t.stockShort.M}
            </span>
            <span className="kpi-sub">
              {t.panicLevel} L{macro.panicLevel}
            </span>
          </div>
        </div>

        <div className="kelly-card">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
            <span className="panel-title" style={{ fontSize: 10 }}>
              {t.kellyTitle}
            </span>
            <span className="tabular muted" style={{ fontSize: 10, whiteSpace: 'nowrap' }}>
              {t.winProb} {fmtPct(strategies.lastOpportunityProbPct, 0)} | {t.edge}{' '}
              <span
                className={
                  strategies.lastKellyEdgePct !== null && strategies.lastKellyEdgePct > 0
                    ? 'up'
                    : 'down'
                }
              >
                {fmtPct(strategies.lastKellyEdgePct, 1, true)}
              </span>
            </span>
          </div>

          <div className="kelly-chart-wrap">
            <KellyEquitySvg history={strategies.history} />
          </div>

          <div className="kelly-table tabular">
            <span className="kelly-table-head muted">{t.metric}</span>
            <span className="kelly-table-head up" style={{ textAlign: 'right' }}>
              {t.kellyHead}
            </span>
            <span className="kelly-table-head down" style={{ textAlign: 'right' }}>
              {t.aggroHead}
            </span>

            <span className="muted">{t.equity}</span>
            <span className="up" style={{ textAlign: 'right', fontWeight: 700 }}>
              {fmtInt(strategies.kelly.equity, ' CR')}
            </span>
            <span className="down" style={{ textAlign: 'right', fontWeight: 700 }}>
              {fmtInt(strategies.aggro.equity, ' CR')}
            </span>

            <span className="muted">{t.maxDd}</span>
            <span style={{ textAlign: 'right' }}>
              {fmtPct(strategies.kelly.maxDrawdownPct, 2)}
            </span>
            <span style={{ textAlign: 'right' }}>
              {fmtPct(strategies.aggro.maxDrawdownPct, 2)}
            </span>

            <span className="muted">{t.bankrupt}</span>
            <span style={{ textAlign: 'right' }}>
              {fmtPct(strategies.kelly.bankruptcyRatePct, 1)} ({strategies.kelly.bankruptCount}/
              {strategies.kelly.cohortSize})
            </span>
            <span className="down" style={{ textAlign: 'right' }}>
              {fmtPct(strategies.aggro.bankruptcyRatePct, 1)} ({strategies.aggro.bankruptCount}/
              {strategies.aggro.cohortSize})
            </span>

            <span className="muted">{t.raidSkip}</span>
            <span style={{ textAlign: 'right' }}>
              {strategies.kelly.raidsTaken} / {strategies.kelly.raidsSkipped}
            </span>
            <span style={{ textAlign: 'right' }}>
              {strategies.aggro.raidsTaken} / {strategies.aggro.raidsSkipped}
            </span>
          </div>
        </div>
      </div>
    </section>
  );
}
