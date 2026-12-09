import { useEffect, useRef } from 'react'
import { FiArrowRight } from 'react-icons/fi'
import steppe from '@/assets/img/steppe-calm.webp'
import { ButtonLink } from '@/components/Button/Button'
import { useI18n } from '@/shared/i18n/I18nContext'
import styles from './Cta.module.css'

const Cta = () => {
  const { t } = useI18n()
  const ref = useRef<HTMLElement>(null)

  // фотография степи медленно «приближается», пока секция проходит через экран
  useEffect(() => {
    const el = ref.current
    if (!el) return
    let raf = 0
    const update = () => {
      raf = 0
      const r = el.getBoundingClientRect()
      const f = Math.min(1, Math.max(0, 1 - (r.top + r.height) / (window.innerHeight + r.height)))
      el.style.setProperty('--f', f.toFixed(3))
    }
    const onScroll = () => {
      if (!raf) raf = requestAnimationFrame(update)
    }
    update()
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => {
      cancelAnimationFrame(raf)
      window.removeEventListener('scroll', onScroll)
    }
  }, [])

  return (
    <section ref={ref} className={styles.cta}>
      <img src={steppe} alt="" className={styles.bg} loading="lazy" />
      <svg className={styles.thread} viewBox="0 0 1200 400" preserveAspectRatio="none" aria-hidden>
        <path d="M -20 392 C 260 384, 420 360, 620 330 S 900 250, 1020 190 S 1170 110, 1240 96" pathLength={1} />
      </svg>
      <div className={styles.inner} data-reveal>
        <h2 className="display">{t.cta.title}</h2>
        <p>{t.cta.text}</p>
        <ButtonLink to="/tutor">
          {t.cta.button}
          <FiArrowRight />
        </ButtonLink>
      </div>
    </section>
  )
}

export default Cta
