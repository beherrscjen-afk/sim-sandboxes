import { useEffect, useState } from 'react';
import { CodeEditorPanel } from './CodeEditorPanel.tsx';
import { DataPathPanel } from './DataPathPanel.tsx';
import { HeaderBar } from './HeaderBar.tsx';
import { I18nContext, Lang, UI_TEXT, detectInitialLang } from './i18n.ts';
import { RamGridPanel } from './RamGridPanel.tsx';
import { useCpuLanguageSync } from './useCpuStore.ts';

export function App() {
  const [lang, setLang] = useState<Lang>(detectInitialLang);
  useCpuLanguageSync(lang);

  useEffect(() => {
    document.title = UI_TEXT[lang].docTitle;
    document.documentElement.lang = lang === 'zh' ? 'zh-CN' : 'en';
  }, [lang]);

  const toggleLang = () => setLang((prev) => (prev === 'zh' ? 'en' : 'zh'));

  return (
    <I18nContext.Provider value={{ lang, toggleLang }}>
      <div className="sandbox-shell">
        <HeaderBar />
        <main className="sandbox-grid">
          <CodeEditorPanel />
          <DataPathPanel />
          <RamGridPanel />
        </main>
      </div>
    </I18nContext.Provider>
  );
}
