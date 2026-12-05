import React from 'react';
import {
  BrickWall,
  Compass,
  Eraser,
  LayoutGrid,
  Maximize2,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
  Shuffle,
  SkipForward,
  Waves,
} from 'lucide-react';
import { PRESET_MAP_IDS, PresetMapId } from '../../engine';
import { BrushTool, Locale, Translations, ViewMode } from '../i18n';

interface TopControlBarProps {
  readonly t: Translations;
  readonly locale: Locale;
  readonly preset: PresetMapId;
  readonly activeBrush: BrushTool;
  readonly viewMode: ViewMode;
  readonly isPlaying: boolean;
  readonly allFinished: boolean;
  readonly hasStale: boolean;
  readonly speed: number;
  readonly onSelectPreset: (preset: PresetMapId) => void;
  readonly onNewSeed: () => void;
  readonly onSelectBrush: (brush: BrushTool) => void;
  readonly onTogglePlay: () => void;
  readonly onStep: () => void;
  readonly onReplan: () => void;
  readonly onReset: () => void;
  readonly onChangeSpeed: (speed: number) => void;
  readonly onChangeView: (view: ViewMode) => void;
  readonly onToggleLocale: () => void;
}

export const TopControlBar: React.FC<TopControlBarProps> = ({
  t,
  locale,
  preset,
  activeBrush,
  viewMode,
  isPlaying,
  allFinished,
  hasStale,
  speed,
  onSelectPreset,
  onNewSeed,
  onSelectBrush,
  onTogglePlay,
  onStep,
  onReplan,
  onReset,
  onChangeSpeed,
  onChangeView,
  onToggleLocale,
}) => {
  return (
    <header className="top-bar">
      <div className="brand-group">
        <div className="brand-mark" aria-hidden="true">
          <Compass size={16} />
        </div>
        <div className="brand-text">
          <span className="brand-title">{t.appTitle}</span>
          <span className="brand-subtitle">{t.appSubtitle}</span>
        </div>
      </div>

      <div className="toolbar-divider" />

      <div className="control-group">
        <label htmlFor="preset-select" className="control-label">
          {t.presetLabel}
        </label>
        <select
          id="preset-select"
          data-testid="preset-select"
          className="select-field"
          value={preset}
          onChange={(e) => onSelectPreset(e.target.value as PresetMapId)}
        >
          {PRESET_MAP_IDS.map((id) => (
            <option key={id} value={id}>
              {t.presets[id]}
            </option>
          ))}
        </select>
        <button
          type="button"
          data-testid="seed-btn"
          className="btn btn-outline btn-icon"
          title={t.newSeedTitle}
          onClick={onNewSeed}
        >
          <Shuffle size={14} />
        </button>
      </div>

      <div className="toolbar-divider" />

      <div className="control-group" role="group" aria-label={t.brushLabel}>
        <span className="control-label">{t.brushLabel}</span>
        <div className="segmented-group">
          <button
            type="button"
            data-testid="brush-wall"
            className={`btn ${activeBrush === 'wall' ? 'btn-active' : ''}`}
            onClick={() => onSelectBrush('wall')}
          >
            <BrickWall size={13} />
            <span>{t.brushes.wall}</span>
          </button>
          <button
            type="button"
            data-testid="brush-swamp"
            className={`btn ${activeBrush === 'swamp' ? 'btn-active-swamp' : ''}`}
            onClick={() => onSelectBrush('swamp')}
          >
            <Waves size={13} />
            <span>{t.brushes.swamp}</span>
          </button>
          <button
            type="button"
            data-testid="brush-empty"
            className={`btn ${activeBrush === 'empty' ? 'btn-active-erase' : ''}`}
            onClick={() => onSelectBrush('empty')}
          >
            <Eraser size={13} />
            <span>{t.brushes.empty}</span>
          </button>
        </div>
      </div>

      <div className="toolbar-divider" />

      <div className="control-group">
        <button
          type="button"
          data-testid="play-pause-btn"
          className="btn btn-primary"
          onClick={onTogglePlay}
        >
          {isPlaying ? <Pause size={13} /> : <Play size={13} />}
          <span>{isPlaying ? t.controls.pause : t.controls.play}</span>
        </button>

        <button
          type="button"
          data-testid="step-btn"
          className="btn btn-outline"
          disabled={isPlaying || (allFinished && !hasStale)}
          onClick={onStep}
        >
          <SkipForward size={13} />
          <span>{t.controls.step}</span>
        </button>

        <button
          type="button"
          data-testid="replan-btn"
          className={`btn ${hasStale ? 'btn-replan-alert' : 'btn-outline'}`}
          onClick={onReplan}
        >
          <RefreshCw size={13} />
          <span>{t.controls.replan}</span>
        </button>

        <button
          type="button"
          data-testid="reset-btn"
          className="btn btn-outline"
          onClick={onReset}
        >
          <RotateCcw size={13} />
          <span>{t.controls.reset}</span>
        </button>

        <div className="speed-control">
          <span className="control-label">{t.controls.speed}</span>
          <input
            data-testid="speed-slider"
            type="range"
            min={1}
            max={16}
            step={1}
            value={speed}
            onChange={(e) => onChangeSpeed(Number(e.target.value))}
            className="speed-slider"
            aria-label={t.controls.speed}
          />
          <span className="speed-readout" data-testid="speed-value">
            {speed}x
          </span>
        </div>
      </div>

      <div className="toolbar-divider" />

      <div className="control-group">
        <div className="segmented-group">
          <button
            type="button"
            data-testid="view-race-btn"
            className={`btn ${viewMode === 'race' ? 'btn-active' : ''}`}
            onClick={() => onChangeView('race')}
          >
            <LayoutGrid size={13} />
            <span>{t.views.race}</span>
          </button>
          <button
            type="button"
            data-testid="view-editor-btn"
            className={`btn ${viewMode === 'editor' ? 'btn-active' : ''}`}
            onClick={() => onChangeView('editor')}
          >
            <Maximize2 size={13} />
            <span>{t.views.editor}</span>
          </button>
        </div>

        <button
          type="button"
          data-testid="lang-toggle-btn"
          className="btn lang-btn"
          title={t.langToggleTitle}
          aria-label={locale === 'zh' ? 'Switch to English' : '切换为中文'}
          onClick={onToggleLocale}
        >
          <span className={locale === 'zh' ? 'lang-active' : 'lang-dim'}>中文</span>
          <span className="lang-sep">/</span>
          <span className={locale === 'en' ? 'lang-active' : 'lang-dim'}>EN</span>
        </button>
      </div>
    </header>
  );
};
