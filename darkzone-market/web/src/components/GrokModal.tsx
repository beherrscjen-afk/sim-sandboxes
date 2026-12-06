import { Bot, ShieldCheck, Terminal, X } from 'lucide-react'
import { grokIntegration, type SnapshotV1 } from 'darkzone-market'
import type { AIActionLogItem } from '../engine/useMarketEngine'
import { uiCopy, type Language } from '../i18n/copy'

type GrokModalProps = {
  open: boolean
  lang: Language
  snapshot: SnapshotV1
  aiEnabled: boolean
  aiLogs: AIActionLogItem[]
  onToggleAi: (enable: boolean) => void
  onRestartWithAi: (enable: boolean) => void
  onClose: () => void
}

export function GrokModal({
  open,
  lang,
  snapshot,
  aiEnabled,
  aiLogs,
  onToggleAi,
  onRestartWithAi,
  onClose,
}: GrokModalProps) {
  if (!open) return null
  const t = uiCopy[lang]
  const locale = lang === 'zh' ? 'zh-CN' : 'en-US'
  const fmt = (n: number) => n.toLocaleString(locale)

  const needsRestart = snapshot.ai !== null ? !aiEnabled : aiEnabled && snapshot.tick > 0

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="grok-modal-title">
      <div className="modal-card modal-wide">
        <div className="modal-header">
          <div className="modal-title-row">
            <Bot size={20} className="icon-teal" />
            <div>
              <h2 id="grok-modal-title">{t.grokPanelTitle}</h2>
              <span className="grok-sub-badge">{t.grokMockBadge}</span>
            </div>
          </div>
          <button type="button" className="btn-icon" onClick={onClose} aria-label={t.closeModal}>
            <X size={16} />
          </button>
        </div>

        <div className="grok-body">
          <div className="grok-spec-strip">
            <span>
              Provider: <strong>{grokIntegration.provider}</strong>
            </span>
            <span>
              Model: <code className="mono-code">{grokIntegration.model}</code>
            </span>
            <span>
              Env: <code className="mono-code">{grokIntegration.keyEnv}</code>
            </span>
            <span>
              Endpoint: <code className="mono-code">{grokIntegration.baseURL}/chat/completions</code>
            </span>
          </div>

          <p className="grok-desc">{t.grokDesc}</p>

          <div className="grok-toggle-card">
            <label className="grok-checkbox-row">
              <input
                type="checkbox"
                checked={aiEnabled}
                onChange={(e) => onToggleAi(e.target.checked)}
              />
              <span>{t.grokToggleLabel}</span>
            </label>

            {needsRestart && (
              <button
                type="button"
                className="btn-primary btn-sm"
                onClick={() => onRestartWithAi(aiEnabled)}
              >
                {t.grokApplyRestart}
              </button>
            )}
          </div>

          {snapshot.ai && snapshot.leaderboard.ai && (
            <div className="grok-live-stats">
              <div className="grok-stat-box">
                <span>{t.grokRankLabel}</span>
                <strong className="mono-num icon-teal">
                  #{snapshot.leaderboard.ai.rank} / {snapshot.leaderboard.total}
                </strong>
                <small>{snapshot.ai.resting ? t.grokResting : t.grokActive}</small>
              </div>
              <div className="grok-stat-box">
                <span>{t.grokWealthLabel}</span>
                <strong className="mono-num">{fmt(snapshot.leaderboard.ai.totalValue)}</strong>
                <small>
                  {lang === 'zh' ? '你当前' : 'You'}: #{snapshot.leaderboard.player.rank} (
                  {fmt(snapshot.leaderboard.player.totalValue)})
                </small>
              </div>
              <div className="grok-stat-box">
                <span>{t.grokCashLabel}</span>
                <strong className="mono-num">{fmt(snapshot.ai.cash)}</strong>
                <small>
                  {lang === 'zh' ? '在架挂单' : 'Orders'}: {snapshot.ai.orders.length}
                </small>
              </div>
            </div>
          )}

          <div className="grok-log-box">
            <strong>{t.grokLastActionLabel}</strong>
            {aiLogs.length === 0 ? (
              <p className="muted-note">{t.grokNoActions}</p>
            ) : (
              <ul className="grok-log-list">
                {aiLogs
                  .slice()
                  .reverse()
                  .slice(0, 6)
                  .map((item, idx) => (
                    <li key={idx}>
                      <span className="mono-num muted-inline">T{item.tick}</span>
                      <span className={item.ok ? '' : 'down-text'}>{item.summary}</span>
                    </li>
                  ))}
              </ul>
            )}
          </div>

          <div className="grok-node-guide">
            <div className="node-guide-head">
              <Terminal size={14} className="icon-amber" />
              <strong>{t.grokNodeGuideTitle}</strong>
              <ShieldCheck size={14} className="up-text" />
            </div>
            <p>{t.grokNodeGuideBody}</p>
            <pre className="cli-snippet">
              <code>
                {`export XAI_API_KEY="your-xai-api-key"\nnpm run cli:play -- --live-ai --lang ${lang}\nnpm run cli:benchmark -- --seed ${snapshot.seed} --live-ai`}
              </code>
            </pre>
          </div>
        </div>

        <div className="modal-actions">
          <button type="button" className="btn-primary" onClick={onClose}>
            {t.closeModal}
          </button>
        </div>
      </div>
    </div>
  )
}
