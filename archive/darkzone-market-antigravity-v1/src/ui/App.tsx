import { useEffect, useState } from 'react';
import { Side } from '../engine/index.ts';
import { EventFeedPanel } from './EventFeedPanel.tsx';
import { GodModeAndGrokPanel } from './GodModeAndGrokPanel.tsx';
import { HeaderBar } from './HeaderBar.tsx';
import { I18nContext, Lang, UI_TEXT, detectInitialLang } from './i18n.ts';
import { MacroAndKellyPanel } from './MacroAndKellyPanel.tsx';
import { MarketChart } from './MarketChart.tsx';
import { OrderBookAndTape } from './OrderBookAndTape.tsx';
import { OrderTicketPanel } from './OrderTicketPanel.tsx';
import { useSimLifecycle } from './useSimStore.ts';

export interface ClickedBookLevel {
  price: number;
  levelSide: Side;
  isWall: boolean;
  nonce: number;
}

export function App() {
  useSimLifecycle();
  const [lang, setLang] = useState<Lang>(detectInitialLang);
  const [clickedBookLevel, setClickedBookLevel] = useState<ClickedBookLevel | null>(null);

  useEffect(() => {
    document.title = UI_TEXT[lang].docTitle;
    document.documentElement.lang = lang === 'zh' ? 'zh-CN' : 'en';
  }, [lang]);

  const toggleLang = () => setLang((prev) => (prev === 'zh' ? 'en' : 'zh'));

  return (
    <I18nContext.Provider value={{ lang, toggleLang, setLang }}>
      <div className="terminal-shell">
        <HeaderBar />

        <main className="main-grid">
          <MarketChart />
          <OrderBookAndTape
            onSelectLevel={(lvl) =>
              setClickedBookLevel((prev) => ({
                ...lvl,
                nonce: (prev?.nonce ?? 0) + 1,
              }))
            }
          />
          <MacroAndKellyPanel />
        </main>

        <section className="bottom-grid">
          <GodModeAndGrokPanel />
          <OrderTicketPanel clickedLevel={clickedBookLevel} />
          <EventFeedPanel />
        </section>
      </div>
    </I18nContext.Provider>
  );
}
