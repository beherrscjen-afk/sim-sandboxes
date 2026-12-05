import { useState } from 'react';
import { fmtInt } from './format.ts';
import { UI_TEXT, localizeEventMessage, useI18n } from './i18n.ts';
import { useSimSlice } from './useSimStore.ts';

export function EventFeedPanel() {
  const events = useSimSlice((s) => s.events);
  const leaderboard = useSimSlice((s) => s.macro.leaderboard);
  const [tab, setTab] = useState<'EVENTS' | 'LEADERS'>('EVENTS');
  const { lang } = useI18n();
  const t = UI_TEXT[lang].feed;

  const levelClass = (lvl: string) => {
    if (lvl === 'SHOCK') return 'amber';
    if (lvl === 'WARN') return 'down';
    if (lvl === 'POLICY') return 'cyan';
    if (lvl === 'TRADE') return 'up';
    return 'muted';
  };

  return (
    <section className="panel" data-testid="event-feed-panel">
      <div className="panel-header">
        <span className="panel-title">
          {tab === 'EVENTS' ? t.eventsTitle : t.leadersTitle}
        </span>
        <div style={{ display: 'flex', gap: 4 }}>
          <button
            type="button"
            className={`chip-btn ${tab === 'EVENTS' ? 'amber' : ''}`}
            onClick={() => setTab('EVENTS')}
          >
            {t.eventsTab}
          </button>
          <button
            type="button"
            className={`chip-btn ${tab === 'LEADERS' ? 'amber' : ''}`}
            onClick={() => setTab('LEADERS')}
          >
            {t.leadersTab}
          </button>
        </div>
      </div>

      {tab === 'EVENTS' ? (
        <div className="feed-list tabular">
          {events.map((ev) => (
            <div key={ev.id} className="feed-item">
              <span className="muted">T{ev.tick}</span>
              <span className={levelClass(ev.level)} style={{ fontWeight: 700, fontSize: 9.5 }}>
                {t.levels[ev.level]}
              </span>
              <span style={{ color: '#cfd8e3', wordBreak: 'break-word' }}>
                {localizeEventMessage(ev, lang)}
              </span>
            </div>
          ))}
        </div>
      ) : (
        <div className="feed-list tabular">
          <div className="leader-row muted" style={{ fontSize: 9.5 }}>
            <span>#</span>
            <span>{t.colAccount}</span>
            <span>{t.colRole}</span>
            <span style={{ textAlign: 'right' }}>{t.colEquity}</span>
          </div>
          {leaderboard.map((entry, idx) => (
            <div key={entry.accountId} className="leader-row">
              <span className="muted">{idx + 1}</span>
              <span className={entry.role === 'PLAYER' ? 'amber' : ''}>{entry.accountId}</span>
              <span className="muted">{t.roles[entry.role]}</span>
              <span style={{ textAlign: 'right', fontWeight: 700 }}>
                {fmtInt(entry.equity, ' CR')}
              </span>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
