import { useEffect, useState, type ReactNode } from 'react'
import { I18nContext, LANGS, type Lang } from '@/shared/i18n/I18nContext'
import { en } from '@/shared/i18n/en'
import { kk } from '@/shared/i18n/kk'
import { ru } from '@/shared/i18n/ru'

const dictionaries = { ru, kk, en }

const getInitialLang = (): Lang => {
  try {
    const saved = localStorage.getItem('lang') as Lang | null
    if (saved && LANGS.includes(saved)) return saved
  } catch {
    return 'ru'
  }
  const nav = navigator.language.toLowerCase()
  if (nav.startsWith('kk')) return 'kk'
  if (nav.startsWith('en')) return 'en'
  return 'ru'
}

export const I18nProvider = ({ children }: { children: ReactNode }) => {
  const [lang, setLang] = useState<Lang>(getInitialLang)

  useEffect(() => {
    document.documentElement.lang = lang
    document.title = dictionaries[lang].meta.title
    try {
      localStorage.setItem('lang', lang)
    } catch {
      /* приватный режим: язык просто не запомнится */
    }
  }, [lang])

  return <I18nContext.Provider value={{ lang, t: dictionaries[lang], setLang }}>{children}</I18nContext.Provider>
}
