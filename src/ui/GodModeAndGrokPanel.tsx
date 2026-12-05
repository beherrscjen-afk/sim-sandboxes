import { useState } from 'react';
import { Zap, Coins, TrendingDown, Percent, AlertTriangle, Settings2 } from 'lucide-react';
import { ShockType } from '../engine/index.ts';
import { UI_TEXT, localizeGrokAction, localizeGrokReason, useI18n } from './i18n.ts';
import { getSimController, useSimSlice } from './useSimStore.ts';

const SHOCK_TYPES: ReadonlyArray<{ type: ShockType; icon: typeof Coins }> = [
  { type: 'QE_MINT', icon: Coins },
  { type: 'DROP_HALVE', icon: TrendingDown },
  { type: 'TAX_DOUBLE', icon: Percent },
  { type: 'PANIC_RUMOR', icon: AlertTriangle },
];

export function GodModeAndGrokPanel() {
  const controller = getSimController();
  const shocks = useSimSlice((s) => s.macro.shocks);
  const grok = useSimSlice((s) => s.grok);
  const { lang } = useI18n();
  const t = UI_TEXT[lang].godMode;
  const grokModeLabel = UI_TEXT[lang].grokMode[grok.mode];

  const [showConfig, setShowConfig] = useState(false);
  const [apiKeyInput, setApiKeyInput] = useState('');
  const [baseUrlInput, setBaseUrlInput] = useState(grok.baseUrl);
  const [modelInput, setModelInput] = useState(grok.model);

  const applyGrokConfig = () => {
    controller.setGrokConfig({
      apiKey: apiKeyInput,
      baseUrl: baseUrlInput,
      model: modelInput,
    });
    setShowConfig(false);
  };

  const localizedAction = localizeGrokAction(grok.lastAction, lang);
  const localizedReason = localizeGrokReason(grok.lastReason, lang);

  return (
    <section className="panel" data-testid="godmode-panel">
      <div className="panel-header">
        <span className="panel-title">
          <Zap size={12} className="amber" />
          <span>{t.title}</span>
        </span>
        <span className="muted" style={{ fontSize: 10 }}>
          {t.bounded}
        </span>
      </div>

      <div className="panel-body">
        <div className="shock-grid">
          {SHOCK_TYPES.map(({ type, icon: Icon }) => {
            const st = shocks[type];
            const active = st.stacks > 0;
            const info = t.shocks[type];
            return (
              <div
                key={type}
                data-testid={`shock-card-${type}`}
                className={`shock-card ${active ? 'shock-active' : ''}`}
              >
                <div className="shock-btn-top">
                  <span className="shock-card-title">
                    <Icon size={12} className={active ? 'amber' : 'muted'} />
                    <span>{info.title}</span>
                  </span>
                  <div className="shock-stepper tabular">
                    <button
                      type="button"
                      data-testid={`shock-dec-${type}`}
                      className="stepper-btn"
                      disabled={st.stacks <= 0}
                      title={t.stepDownTip}
                      onClick={() =>
                        controller.dispatchCommand({
                          type: 'TRIGGER_SHOCK',
                          shock: type,
                          delta: -1,
                          source: 'USER',
                        })
                      }
                    >
                      -
                    </button>
                    <span
                      data-testid={`shock-stacks-${type}`}
                      className={`shock-level ${active ? 'amber' : 'muted'}`}
                    >
                      {st.stacks}/{st.maxStacks}
                    </span>
                    <button
                      type="button"
                      data-testid={`shock-inc-${type}`}
                      className="stepper-btn"
                      disabled={st.stacks >= st.maxStacks}
                      title={t.stepUpTip}
                      onClick={() =>
                        controller.dispatchCommand({
                          type: 'TRIGGER_SHOCK',
                          shock: type,
                          delta: 1,
                          source: 'USER',
                        })
                      }
                    >
                      +
                    </button>
                  </div>
                </div>
                <div className="shock-card-sub">
                  <span className="shock-btn-desc">{info.desc}</span>
                  {active && (
                    <span className="tabular amber" style={{ fontSize: 9.5, whiteSpace: 'nowrap' }}>
                      {st.remainingTicks}
                      {t.tickUnit}
                    </span>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        <div className="grok-box">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span className="panel-title" style={{ fontSize: 10 }}>
              {t.grokHeader} [{grokModeLabel}]
            </span>
            <div style={{ display: 'flex', gap: 4 }}>
              <button
                type="button"
                className="chip-btn"
                onClick={() => controller.setGrokEnabled(!grok.enabled)}
              >
                {grok.enabled ? t.disable : t.enable}
              </button>
              <button
                type="button"
                className="chip-btn"
                onClick={() => setShowConfig((v) => !v)}
                title={t.keyTip}
              >
                <Settings2 size={10} style={{ verticalAlign: 'middle' }} /> {t.keyBtn}
              </button>
            </div>
          </div>

          {showConfig ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              <div className="grok-config-row">
                <input
                  type="password"
                  className="input-terminal"
                  placeholder={t.apiKeyPh}
                  value={apiKeyInput}
                  onChange={(e) => setApiKeyInput(e.target.value)}
                />
                <input
                  type="text"
                  className="input-terminal"
                  placeholder={t.modelPh}
                  value={modelInput}
                  onChange={(e) => setModelInput(e.target.value)}
                />
              </div>
              <div style={{ display: 'flex', gap: 4 }}>
                <input
                  type="text"
                  className="input-terminal"
                  placeholder={t.baseUrlPh}
                  value={baseUrlInput}
                  onChange={(e) => setBaseUrlInput(e.target.value)}
                />
                <button type="button" className="btn btn-active" onClick={applyGrokConfig}>
                  {t.save}
                </button>
              </div>
            </div>
          ) : (
            <div style={{ fontSize: 10.5, display: 'flex', flexDirection: 'column', gap: 2 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span className="cyan tabular">
                  {t.actPrefix}: {localizedAction}
                </span>
                <span className="muted tabular">
                  {grok.lastDecisionTick !== null ? `T${grok.lastDecisionTick}` : '—'} | {t.liveLabel}{' '}
                  {grok.liveSuccessCount}/{grok.liveRequestCount}
                </span>
              </div>
              <div
                className="muted"
                style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
                title={localizedReason}
              >
                {localizedReason}
              </div>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
