import mark from '@/assets/img/mark-sm.png'
import { useI18n } from '@/shared/i18n/I18nContext'
import styles from './Logo.module.css'

/** Знак — настоящая нить из Flow: клубок распутывается в путь. */
const Logo = ({ className = '' }: { className?: string }) => {
  const { t } = useI18n()
  return (
    <span className={`${styles.logo} ${className}`}>
      <img src={mark} alt="" className={styles.mark} width={96} height={32} />
      <span className={styles.word}>{t.common.brand}</span>
    </span>
  )
}

export default Logo
