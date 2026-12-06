import { useEffect, useState } from 'react'
import { Bot, Languages, Pause, Play, RotateCcw, StepForward } from 'lucide-react'
import type { Mode, SnapshotV1 } from 'darkzone-market'
import type { Speed } from '../engine/types'
import { uiCopy, type Language } from '../i18n/copy'

const SPEEDS: readonly Speed[] = [0.5, 1, 1.5, 2, 5]

type TopCommandBarProps = {
  lang: Language
  onToggleLang: () => void
  snapshot: SnapshotV1
  aiEnabled: boolean
  onOpenGrok: () => void
  onTogglePlay: () => void
  onStep: () => void
  onSetSpeed: (speed: Speed) => void
  onRequestNewRun: (mode: Mode, seed: number) => void
}

export function TopCommandBar({
  lang,
  onToggleLang,
  snapshot,
  aiEnabled,
  onOpenGrok,
  onTogglePlay,
  onStep,
  onSetSpeed,
  onRequestNewRun,
}: TopCommandBarProps) {
  const t = uiCopy[lang]
  const [draftMode, setDraftMode] = useState<Mode>(snapshot.mode)
  const [draftSeed, setDraftSeed] = useState<string>(String(snapshot.seed))

  useEffect(() => {
    setDraftMode(snapshot.mode)
    setDraftSeed(String(snapshot.seed))
  }, [snapshot.mode, snapshot.seed])

  const statusText = snapshot.ended
    ? t.statusEnded
    : snapshot.running
      ? t.statusRunning
      : t.statusPaused

  const statusClass = snapshot.ended ? 'status-ended' : snapshot.running ? 'status-live' : 'status-paused'

  const handleRestartClick = () => {
    const parsed = Number(draftSeed)
    const validSeed = Number.isSafeInteger(parsed) && parsed >= 0 && parsed <= 0xffff_ffff ? parsed : 42
    setDraftSeed(String(validSeed))
    onRequestNewRun(draftMode, validSeed)
  }

  return (
    <header className="topbar">
      <div className="topbar-left">
        <div className="brand-mark" aria-hidden="true">
          <span className="brand-mark-inner" />
        </div>
        <div className="brand-text">
          <h1>{t.brandTitle}</h1>
          <span className="brand-sub">{t.brandSub}</span>
        </div>
      </div>

      <div className="timeline-dock" role="region" aria-label={t.speedLabel}>
        <div className={`run-status-pill ${statusClass}`}>
          <span className="status-dot" aria-hidden="true" />
          <span>{statusText}</span>
          <span className="tick-badge">
            {t.tickCounter} {snapshot.tick}
            {snapshot.endTick ? ` / ${snapshot.endTick}` : ''}
          </span>
        </div>

        <div className="clock-buttons">
          <button
            type="button"
            className="btn-primary btn-clock-main"
            disabled={snapshot.ended}
            onClick={onTogglePlay}
            aria-label={snapshot.running ? t.pause : t.resume}
          >
            {snapshot.running ? <Pause size={15} /> : <Play size={15} />}
            <span>{snapshot.running ? t.pause : t.resume}</span>
          </button>

          <button
            type="button"
            className="btn-ghost"
            disabled={snapshot.ended || snapshot.running}
            onClick={onStep}
            title={snapshot.running ? t.pause : t.step}
          >
            <StepForward size={15} />
            <span>{t.step}</span>
          </button>

          <div className="speed-bar" role="group" aria-label={t.speedLabel}>
            {SPEEDS.map((s) => (
              <button
                key={s}
                type="button"
                className={`speed-pill ${snapshot.speed === s ? 'active' : ''}`}
                disabled={snapshot.ended}
                aria-pressed={snapshot.speed === s}
                onClick={() => onSetSpeed(s)}
              >
                {s}×
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="topbar-right">
        <div className="session-controls">
          <select
            aria-label={t.modeSandbox}
            value={draftMode}
            onChange={(e) => setDraftMode(e.target.value as Mode)}
            className="compact-select"
          >
            <option value="sandbox">{t.modeSandbox}</option>
            <option value="challenge">{t.modeChallenge}</option>
          </select>

          <label className="seed-field" title={t.seedLabel}>
            <span>{t.seedLabel}</span>
            <input
              type="number"
              min={0}
              max={4294967295}
              step={1}
              value={draftSeed}
              onChange={(e) => setDraftSeed(e.target.value)}
            />
          </label>

          <button type="button" className="btn-ghost" onClick={handleRestartClick}>
            <RotateCcw size={14} />
            <span>{t.newRun}</span>
          </button>
        </div>

        <button
          type="button"
          className={`grok-top-btn ${aiEnabled && snapshot.ai ? 'grok-on' : 'grok-off'}`}
          onClick={onOpenGrok}
        >
          <Bot size={16} />
          <div className="grok-top-text">
            <span className="grok-top-name">{t.grokBtnLabel}</span>
            <span className="grok-top-sub">
              {snapshot.ai
                ? `${t.grokActivePill}${snapshot.leaderboard.ai ? ` · #${snapshot.leaderboard.ai.rank}` : ''}`
                : t.grokOffPill}
            </span>
          </div>
        </button>

        <button
          type="button"
          className="btn-lang"
          onClick={onToggleLang}
          aria-label={lang === 'zh' ? 'Switch to English' : '切换为中文'}
        >
          <Languages size={15} />
          <span>{lang === 'zh' ? 'EN / 中文' : '中文 / EN'}</span>
        </button>
      </div>
    </header>
  )
}
