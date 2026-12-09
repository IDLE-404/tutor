import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { FiArrowRight, FiMenu, FiX } from 'react-icons/fi'
import { ButtonLink } from '@/components/Button/Button'
import LangSwitch from '@/components/LangSwitch/LangSwitch'
import Logo from '@/components/Logo/Logo'
import { useI18n } from '@/shared/i18n/I18nContext'
import styles from './Header.module.css'

const Header = () => {
  const { t } = useI18n()
  const [open, setOpen] = useState(false)
  const [hidden, setHidden] = useState(false)
  const [scrolled, setScrolled] = useState(false)
  const lastScroll = useRef(0)

  useEffect(() => {
    const handleScroll = () => {
      const current = window.scrollY
      setHidden(current > lastScroll.current && current > 160)
      setScrolled(current > 24)
      lastScroll.current = current
    }
    const raf = requestAnimationFrame(handleScroll)
    window.addEventListener('scroll', handleScroll, { passive: true })
    return () => {
      cancelAnimationFrame(raf)
      window.removeEventListener('scroll', handleScroll)
    }
  }, [])

  const sections = [
    { href: '/#scenarios', label: t.header.scenarios },
    { href: '/#how', label: t.header.how },
    { href: '/#offline', label: t.header.offline },
  ]

  const close = () => setOpen(false)

  return (
    <header
      className={`${styles.header} ${open ? styles.open : ''} ${hidden && !open ? styles.hidden : ''} ${scrolled || open ? styles.scrolled : ''}`}
    >
      <div className={styles.bar}>
        <Link to="/" className={styles.logo} onClick={close} aria-label={t.common.brand}>
          <Logo />
        </Link>

        <nav className={styles.nav}>
          {sections.map(({ href, label }) => (
            <a key={href} href={href} className={styles.link} onClick={close}>
              {label}
            </a>
          ))}
        </nav>

        <div className={styles.actions}>
          <LangSwitch />
          <ButtonLink to="/tutor" size="sm" className={styles.cta}>
            {t.header.open}
            <FiArrowRight />
          </ButtonLink>
        </div>

        <button className={styles.burger} onClick={() => setOpen((v) => !v)} aria-label={t.header.menu} aria-expanded={open}>
          {open ? <FiX /> : <FiMenu />}
        </button>
      </div>

      <div className={styles.drawer} aria-hidden={!open}>
        {sections.map(({ href, label }, index) => (
          <a key={href} href={href} onClick={close} style={{ transitionDelay: `${open ? 0.05 * index : 0}s` }}>
            <span className="mono">0{index + 1}</span>
            {label}
          </a>
        ))}
        <div className={styles.drawerFoot}>
          <LangSwitch />
          <ButtonLink to="/tutor" onClick={close}>
            {t.header.open}
            <FiArrowRight />
          </ButtonLink>
        </div>
      </div>
    </header>
  )
}

export default Header
