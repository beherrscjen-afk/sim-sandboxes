import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'

type Language = 'zh' | 'en'
const LanguageContext = createContext<{lang: Language; toggle: () => void}>({
  lang: 'en',
  toggle: () => {},
})
const assetNames = {
  zh: ['加密芯片', '能源电池', '净水'],
  en: ['Crypto Chip', 'Energy Cell', 'Clean Water'],
} as const

export function LanguageProvider({children}: {children: ReactNode}) {
  const [lang, setLang] = useState<Language>(() =>
    navigator.language.toLowerCase().startsWith('zh') ? 'zh' : 'en',
  )
  const value = useMemo(
    () => ({lang, toggle: () => setLang(current => current === 'zh' ? 'en' : 'zh')}),
    [lang],
  )
  useEffect(() => {
    document.documentElement.lang = lang === 'zh' ? 'zh-CN' : 'en'
    document.title = lang === 'zh' ? 'Darkzone · 暗区市场模拟器' : 'Darkzone · Market Simulator'
  }, [lang])
  return <LanguageContext.Provider value={value}>{children}</LanguageContext.Provider>
}

export function useLang() {
  return useContext(LanguageContext)
}

const translate = {
  zh: (zh: string, _en: string) => zh,
  en: (_zh: string, en: string) => en,
}
export function useT() {
  return translate[useLang().lang]
}

export function useAssetNames() {
  return assetNames[useLang().lang]
}

export function assetName(lang: Language, index: 0|1|2) {
  return assetNames[lang][index]
}
