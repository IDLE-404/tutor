import { LANGS, useI18n } from '@/shared/i18n/I18nContext'
import styles from './LangSwitch.module.css'

const LangSwitch = ({ className = '' }: { className?: string }) => {
  const { lang, setLang } = useI18n()
  const index = LANGS.indexOf(lang)

  return (
    <div className={`${styles.switch} ${className}`} role="group" aria-label="Language">
      <span className={styles.thumb} style={{ transform: `translateX(${index * 100}%)` }} />
      {LANGS.map((code) => (
        <button
          key={code}
          type="button"
          className={lang === code ? styles.active : ''}
          aria-pressed={lang === code}
          onClick={() => setLang(code)}
        >
          {code.toUpperCase()}
        </button>
      ))}
    </div>
  )
}

export default LangSwitch
