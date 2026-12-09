import { Link } from 'react-router-dom'
import Logo from '@/components/Logo/Logo'
import { useI18n } from '@/shared/i18n/I18nContext'
import styles from './Footer.module.css'

const Footer = () => {
  const { t } = useI18n()
  return (
    <footer className={styles.footer}>
      <div className={styles.row}>
        <Link to="/">
          <Logo />
        </Link>
        <nav className={styles.links}>
          <a href="#scenarios">{t.header.scenarios}</a>
          <a href="#how">{t.header.how}</a>
          <a href="#offline">{t.header.offline}</a>
          <Link to="/tutor">{t.header.open}</Link>
        </nav>
      </div>
      <div className={`${styles.meta} mono`}>
        <span>{t.footer.line}</span>
        <span>{t.footer.data}</span>
      </div>
    </footer>
  )
}

export default Footer
