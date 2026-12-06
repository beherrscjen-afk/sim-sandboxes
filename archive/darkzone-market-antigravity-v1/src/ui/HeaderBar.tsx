import { Pause, Play, RotateCcw, Cpu, Languages } from 'lucide-react';
import { ASSET_IDS, AssetId, SimSpeed } from '../engine/index.ts';
import { fmtBpsAsPct, fmtInt } from './format.ts';
import { ASSET_I18N, UI_TEXT, useI18n } from './i18n.ts';
import { getSimController, useSimSlice } from './useSimStore.ts';

const SPEEDS: readonly SimSpeed[] = [1, 2, 5];

export function HeaderBar() {
  const controller = getSimController();
  const meta = useSimSlice((s) => s.meta);
  const assets = useSimSlice((s) => s.assets);
  const grok = useSimSlice((s) => s.grok);
  const { lang, toggleLang } = useI18n();
  const t = UI_TEXT[lang];

  const grokBadgeClass =
    grok.mode === 'GROK_LIVE'
      ? 'pill pill-bull'
      : grok.mode === 'LOCAL_FALLBACK'
        ? 'pill pill-amber'
        : grok.mode === 'LOCAL'
          ? 'pill pill-cyan'
          : 'pill';

  const grokLabel = t.grokMode[grok.mode];

  return (
    <header className="header-bar">
      <div className="brand-cluster">
        <div className="brand-title">
          <span>{t.brandTitle}</span>
        </div>
        <div className="brand-meta tabular">
          <span className="pill">
            {t.tickPrefix} {String(meta.tick).padStart(4, '0')}
          </span>
          <span className="muted">
            {t.runPrefix} #{meta.runId}
          </span>
        </div>
      </div>

      <nav className="asset-tabs" aria-label="Asset Selector">
        {ASSET_IDS.map((id: AssetId) => {
          const a = assets[id];
          const isUp = (a.changeBps ?? 0) >= 0;
          const assetText = ASSET_I18N[lang][id];
          return (
            <button
              key={id}
              type="button"
              data-testid={`asset-tab-${id}`}
              className={`asset-tab ${meta.selectedAsset === id ? 'active' : ''}`}
              onClick={() => controller.dispatchCommand({ type: 'SELECT_ASSET', asset: id })}
            >
              <span className="asset-tab-ticker">
                {lang === 'zh' ? `${assetText.short} ${a.ticker}` : a.ticker}
              </span>
              <span className="asset-tab-price tabular">{fmtInt(a.lastPrice)}</span>
              <span className={`asset-tab-chg tabular ${isUp ? 'up' : 'down'}`}>
                {fmtBpsAsPct(a.changeBps, 2, true)}
              </span>
            </button>
          );
        })}
      </nav>

      <div className="transport-cluster">
        <button
          type="button"
          data-testid="toggle-play-btn"
          className={`btn ${meta.running ? 'btn-bull' : 'btn-active'}`}
          onClick={() => (meta.running ? controller.stop() : controller.start())}
        >
          {meta.running ? <Pause size={12} /> : <Play size={12} />}
          <span>{meta.running ? t.pause : t.play}</span>
        </button>

        {SPEEDS.map((sp) => (
          <button
            key={sp}
            type="button"
            data-testid={`speed-btn-${sp}x`}
            className={`btn tabular ${meta.speed === sp ? 'btn-active' : ''}`}
            onClick={() => controller.setSpeed(sp)}
          >
            {sp}×
          </button>
        ))}

        <button
          type="button"
          data-testid="reset-sim-btn"
          className="btn"
          onClick={() => controller.reset()}
          title={t.resetTitle}
        >
          <RotateCcw size={12} />
          <span>{t.reset}</span>
        </button>

        <button
          type="button"
          data-testid="grok-toggle-btn"
          className={grokBadgeClass}
          style={{ cursor: 'pointer' }}
          onClick={() => controller.setGrokEnabled(!grok.enabled)}
          title={grok.lastReason}
        >
          <Cpu size={11} />
          <span>{grokLabel}</span>
        </button>

        <button
          type="button"
          data-testid="lang-toggle-btn"
          className="btn btn-lang"
          onClick={toggleLang}
          title="Switch Language / 切换中英文"
        >
          <Languages size={12} />
          <span className={lang === 'zh' ? 'amber' : 'muted'}>中文</span>
          <span className="muted">/</span>
          <span className={lang === 'en' ? 'amber' : 'muted'}>EN</span>
        </button>
      </div>
    </header>
  );
}
