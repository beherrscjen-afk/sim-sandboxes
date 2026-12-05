import {
  Cpu,
  HelpCircle,
  Languages,
  Pause,
  Play,
  RotateCcw,
  SkipForward,
  Undo2,
} from 'lucide-react';
import { PRESET_PROGRAMS, PresetCategory } from '../engine/index.ts';
import { UI_TEXT, useI18n } from './i18n.ts';
import { getCpuStore, useCpuStore } from './useCpuStore.ts';

const CATEGORIES: readonly PresetCategory[] = ['animation', 'game', 'algorithm'];

export function HeaderBar() {
  const store = getCpuStore();
  const presetId = useCpuStore((s) => s.presetId);
  const customEdited = useCpuStore((s) => s.customEdited);
  const isPixelBuild = useCpuStore((s) => s.isPixelBuild);
  const running = useCpuStore((s) => s.running);
  const speed = useCpuStore((s) => s.speed);
  const stepMode = useCpuStore((s) => s.stepMode);
  const cpu = useCpuStore((s) => s.cpu);
  const challengeEnabled = useCpuStore((s) => s.challengeEnabled);
  const quizCorrect = useCpuStore((s) => s.quizCorrectCount);
  const quizTotal = useCpuStore((s) => s.quizTotalCount);

  const { lang, toggleLang } = useI18n();
  const t = UI_TEXT[lang];

  return (
    <header className="header-bar">
      <div className="brand-cluster">
        <div className="brand-title">
          <Cpu size={14} className="cyan" />
          <span>{t.brandTitle}</span>
        </div>

        <label className="preset-wrap">
          <span className="muted" style={{ fontSize: 10 }}>
            {t.presetLabel}
          </span>
          <select
            data-testid="preset-select"
            className="preset-select"
            value={presetId}
            onChange={(e) => store.selectPreset(e.target.value, lang)}
          >
            {CATEGORIES.map((cat) => (
              <optgroup key={cat} label={t.categories[cat]}>
                {PRESET_PROGRAMS.filter((p) => p.category === cat).map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name[lang]}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
        </label>

        {isPixelBuild ? (
          <span className="pill pill-emerald">{t.pixelCustomLabel}</span>
        ) : customEdited ? (
          <span className="pill pill-amber">{t.customLabel}</span>
        ) : null}
      </div>

      <div className="transport-cluster">
        <button
          type="button"
          data-testid="run-toggle-btn"
          className={`btn ${running ? 'btn-amber' : 'btn-emerald'}`}
          onClick={() => (running ? store.stop() : store.start())}
        >
          {running ? <Pause size={12} /> : <Play size={12} />}
          <span>{running ? t.pause : t.run}</span>
        </button>

        <button
          type="button"
          data-testid="step-forward-btn"
          className="btn btn-cyan"
          disabled={cpu.halted && !running}
          onClick={() => store.stepForward()}
        >
          <SkipForward size={12} />
          <span>{t.step}</span>
        </button>

        <button
          type="button"
          data-testid="step-mode-btn"
          className="btn"
          title={t.stepModeTip}
          onClick={() =>
            store.setStepMode(stepMode === 'INSTRUCTION' ? 'CYCLE' : 'INSTRUCTION')
          }
        >
          <span className={stepMode === 'INSTRUCTION' ? 'cyan' : 'amber'}>
            {stepMode === 'INSTRUCTION' ? t.stepModeInstr : t.stepModeCycle}
          </span>
        </button>

        <button
          type="button"
          data-testid="step-back-btn"
          className="btn"
          disabled={cpu.historyCount === 0}
          title={t.stepBackTip}
          onClick={() => store.stepBack()}
        >
          <Undo2 size={12} />
          <span>{t.stepBack}</span>
          <span className="muted tabular">({cpu.historyCount})</span>
        </button>

        <button
          type="button"
          data-testid="reset-btn"
          className="btn"
          onClick={() => store.reset()}
        >
          <RotateCcw size={12} />
          <span>{t.reset}</span>
        </button>

        <div className="speed-control tabular">
          <span className="muted" style={{ fontSize: 10 }}>
            {t.speedLabel}
          </span>
          <input
            type="range"
            data-testid="speed-slider"
            min={1}
            max={10}
            value={speed}
            onChange={(e) => store.setSpeed(Number(e.target.value))}
          />
          <span className="amber" style={{ minWidth: 24, fontSize: 11, fontWeight: 700 }}>
            {speed}×
          </span>
        </div>
      </div>

      <div className="right-cluster">
        <button
          type="button"
          data-testid="realtime-toggle-btn"
          className={`btn ${cpu.realtimeMode ? 'btn-emerald' : ''}`}
          title={t.realtimeTip}
          onClick={() => store.toggleRealtimeMode()}
        >
          <span>{cpu.realtimeMode ? t.realtimeOn : t.realtimeOff}</span>
        </button>

        <button
          type="button"
          data-testid="quiz-toggle-btn"
          className={`btn ${challengeEnabled ? 'btn-amber' : ''}`}
          onClick={() => store.setChallengeEnabled(!challengeEnabled)}
        >
          <HelpCircle size={12} />
          <span>{t.quizBtn}</span>
          {quizTotal > 0 && (
            <span className="tabular emerald">
              {quizCorrect}/{quizTotal}
            </span>
          )}
        </button>

        <button
          type="button"
          data-testid="lang-toggle-btn"
          className="btn"
          onClick={toggleLang}
          title="Switch Language / 切换中英文"
        >
          <Languages size={12} />
          <span className={lang === 'zh' ? 'cyan' : 'muted'}>中文</span>
          <span className="muted">/</span>
          <span className={lang === 'en' ? 'cyan' : 'muted'}>EN</span>
        </button>
      </div>
    </header>
  );
}
