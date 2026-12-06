import { AlertTriangle, CheckCircle2, Clock, PackageCheck, ShieldOff } from 'lucide-react'
import { supplyStrategies, type ActionV1, type SnapshotV1 } from 'darkzone-market'
import type { SupplyStrategy } from '../engine/types'
import type { CycleOutcome } from '../engine/useMarketEngine'
import { getGoodName, getStrategyLabel, uiCopy, type Language } from '../i18n/copy'

type SupplyAndRestPanelProps = {
  lang: Language
  snapshot: SnapshotV1
  lastCycleReport: CycleOutcome | null
  onDispatch: (action: ActionV1) => unknown
}

export function SupplyAndRestPanel({ lang, snapshot, lastCycleReport, onDispatch }: SupplyAndRestPanelProps) {
  const t = uiCopy[lang]
  const locale = lang === 'zh' ? 'zh-CN' : 'en-US'
  const fmt = (n: number) => n.toLocaleString(locale)
  const p = snapshot.player
  const nextDropTicks = Math.max(0, p.nextSupplyTick - snapshot.tick)
  const isLocked = typeof p.lockedResting === 'boolean'
  const effectiveNextStrategy = p.pendingStrategy ?? p.strategy

  const formatGoodsList = (counts?: Partial<Record<string, number>>) => {
    if (!counts) return ''
    return Object.entries(counts)
      .filter(([, v]) => (v ?? 0) > 0)
      .map(([id, v]) => `${getGoodName(lang, id as keyof typeof snapshot.markets)}×${v}`)
      .join(lang === 'zh' ? '、' : ', ')
  }

  return (
    <section className="panel">
      <div className="panel-head">
        <div className="panel-title-group">
          <h2>{t.suppliesTitle}</h2>
        </div>
        <span className="countdown-chip">
          <Clock size={13} />
          <span>{t.prepCycleCountdown(nextDropTicks)}</span>
        </span>
      </div>

      <div className="strategy-section">
        <div className="sub-label-row">
          <span className="sub-label">{t.strategyLabel}</span>
          {p.pendingStrategy && (
            <span className="chip-amber">
              {t.strategyPending}: {getStrategyLabel(lang, p.pendingStrategy)}
            </span>
          )}
        </div>

        <div className="strategy-grid">
          {supplyStrategies.map((strategy: SupplyStrategy) => {
            const active = effectiveNextStrategy === strategy
            return (
              <button
                key={strategy}
                type="button"
                className={`strategy-card ${active ? 'active' : ''}`}
                disabled={snapshot.ended}
                aria-pressed={active}
                onClick={() => onDispatch({ type: 'SET_SUPPLY_STRATEGY', payload: { strategy } })}
              >
                <strong>{getStrategyLabel(lang, strategy)}</strong>
                <span>{t.strategyDesc[strategy]}</span>
              </button>
            )
          })}
        </div>
      </div>

      <div className={`rest-control-card ${p.nextResting ? 'is-resting' : ''}`}>
        <div className="rest-info">
          <div className="rest-title-row">
            <ShieldOff size={16} className={p.nextResting ? 'icon-amber' : 'icon-muted'} />
            <strong>{t.restSwitchTitle}</strong>
          </div>
          <p className="muted-note">{t.restSwitchSub}</p>
          <div className="rest-badges">
            <span className="chip-muted">{t.restCurrentBadge(p.resting)}</span>
            <span className={isLocked ? 'chip-warn' : 'chip-muted'}>
              {isLocked
                ? t.restLockedTag(p.lockedResting!)
                : t.restUnlockedTag(p.restLockTick, p.nextResting)}
            </span>
          </div>
        </div>

        <button
          type="button"
          role="switch"
          aria-checked={p.nextResting}
          disabled={snapshot.ended}
          className={`rest-switch-btn ${p.nextResting ? 'on' : 'off'}`}
          onClick={() => onDispatch({ type: 'SET_REST', payload: { resting: !p.nextResting } })}
        >
          <span className="switch-knob" />
          <span className="switch-text">
            {p.nextResting ? (lang === 'zh' ? '已开启休战' : 'Resting') : lang === 'zh' ? '正常参战' : 'Active'}
          </span>
        </button>
      </div>

      <div className="cycle-report-box">
        <div className="cycle-report-head">
          <PackageCheck size={15} className="icon-amber" />
          <strong>{t.cycleReportTitle}</strong>
          {lastCycleReport && <span className="chip-muted">T{lastCycleReport.tick}</span>}
        </div>

        {!lastCycleReport ? (
          <p className="muted-note">{t.cycleReportEmpty}</p>
        ) : (
          <div className={`cycle-outcome outcome-${lastCycleReport.kind}`}>
            <div className="outcome-title">
              {lastCycleReport.kind === 'PREPARATION_OK' ? (
                <CheckCircle2 size={15} className="up-text" />
              ) : lastCycleReport.kind === 'OPERATION_RESTED' ? (
                <ShieldOff size={15} className="icon-amber" />
              ) : (
                <AlertTriangle size={15} className="down-text" />
              )}
              <strong>{t.cycleStatus[lastCycleReport.kind]}</strong>
            </div>
            {lastCycleReport.consumed && formatGoodsList(lastCycleReport.consumed) && (
              <p className="outcome-line">
                {lang === 'zh' ? '消耗战备：' : 'Consumed: '}
                {formatGoodsList(lastCycleReport.consumed)}
                {lastCycleReport.spent ? ` · ${lang === 'zh' ? '花费' : 'Cash'} ${fmt(lastCycleReport.spent)}` : ''}
              </p>
            )}
            {lastCycleReport.received && formatGoodsList(lastCycleReport.received) && (
              <p className="outcome-line up-text">
                {lang === 'zh' ? '领到物资：' : 'Received: '}
                {formatGoodsList(lastCycleReport.received)}
              </p>
            )}
          </div>
        )}
      </div>
    </section>
  )
}
