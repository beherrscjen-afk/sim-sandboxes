import { AlertCircle, CheckCircle2, Lock, Sparkles, Trophy, X } from 'lucide-react'
import type { SnapshotV1 } from 'darkzone-market'
import type { FeedbackBanner } from '../engine/useMarketEngine'
import { uiCopy, type Language } from '../i18n/copy'

type TelemetryStripProps = {
  lang: Language
  snapshot: SnapshotV1
  feedback: FeedbackBanner | null
  showQuickGuide: boolean
  onDismissGuide: () => void
  onOpenStandings: () => void
}

export function TelemetryStrip({
  lang,
  snapshot,
  feedback,
  showQuickGuide,
  onDismissGuide,
  onOpenStandings,
}: TelemetryStripProps) {
  const t = uiCopy[lang]
  const locale = lang === 'zh' ? 'zh-CN' : 'en-US'
  const fmt = (n: number) => n.toLocaleString(locale)
  const p = snapshot.player
  const nextDropTicks = Math.max(0, p.nextSupplyTick - snapshot.tick)
  const taxPct = (snapshot.economy.taxBps / 100).toFixed(2)
  const heavyTax = snapshot.activeEvents.some((e) => e.event === 'TEMP_TAX')

  return (
    <section className="telemetry-wrap">
      {snapshot.ended && (
        <div className="challenge-end-banner">
          <Trophy size={18} />
          <strong>
            {t.challengeBanner(
              snapshot.leaderboard.player.rank,
              snapshot.leaderboard.total,
              snapshot.leaderboard.player.totalValue,
            )}
          </strong>
        </div>
      )}

      <div className="kpi-grid">
        <div className="kpi-card kpi-cash">
          <span className="kpi-label">{t.cashLabel}</span>
          <strong className="kpi-value">{fmt(p.cash)}</strong>
        </div>
        <div className="kpi-card">
          <span className="kpi-label">{t.lockedLabel}</span>
          <strong className="kpi-value muted-val">{fmt(p.locked)}</strong>
        </div>
        <div className="kpi-card kpi-wealth">
          <span className="kpi-label">{t.totalValueLabel}</span>
          <strong className="kpi-value accent-val">{fmt(snapshot.leaderboard.player.totalValue)}</strong>
        </div>
        <div className="kpi-card">
          <span className="kpi-label">{t.instantLiqLabel}</span>
          <strong className="kpi-value">{fmt(snapshot.leaderboard.player.instantLiquidationValue)}</strong>
        </div>
        <button type="button" className="kpi-card kpi-clickable" onClick={onOpenStandings}>
          <span className="kpi-label">{t.rankLabel}</span>
          <strong className="kpi-value accent-val">
            #{snapshot.leaderboard.player.rank}
            <span className="kpi-sub"> / {snapshot.leaderboard.total}</span>
          </strong>
        </button>
        <div className="kpi-card">
          <span className="kpi-label">{t.nextPrepLabel}</span>
          <strong className="kpi-value">
            {nextDropTicks} {lang === 'zh' ? '回合' : 'T'}
            {typeof p.lockedResting === 'boolean' && (
              <span className="kpi-tag-lock">{p.lockedResting ? (lang === 'zh' ? '锁·休战' : 'Locked·Rest') : (lang === 'zh' ? '锁·参战' : 'Locked·Join')}</span>
            )}
          </strong>
        </div>
        <div className={`kpi-card ${heavyTax ? 'kpi-hazard' : ''}`}>
          <span className="kpi-label">{t.taxRateLabel}</span>
          <strong className="kpi-value">{taxPct}%</strong>
        </div>
      </div>

      {showQuickGuide && (
        <div className="quick-guide">
          <div className="quick-guide-head">
            <div className="quick-guide-title">
              <Sparkles size={15} />
              <strong>{t.quickGuideTitle}</strong>
            </div>
            <button type="button" className="btn-inline" onClick={onDismissGuide}>
              <span>{t.quickGuideDismiss}</span>
              <X size={13} />
            </button>
          </div>
          <div className="quick-guide-grid">
            {t.quickGuideSteps.map((step, idx) => (
              <div key={idx} className="quick-guide-step">
                <span className="step-badge">{idx + 1}</span>
                <span>{step}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {feedback && (
        <div
          className={`feedback-banner ${feedback.ok ? 'feedback-ok' : feedback.markedHelp ? 'feedback-warn' : 'feedback-err'}`}
          role="status"
          aria-live="polite"
        >
          {feedback.ok ? (
            <CheckCircle2 size={16} />
          ) : feedback.markedHelp ? (
            <Lock size={16} />
          ) : (
            <AlertCircle size={16} />
          )}
          <span>{feedback.message}</span>
        </div>
      )}
    </section>
  )
}
