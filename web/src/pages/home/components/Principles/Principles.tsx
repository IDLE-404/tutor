import type { PointerEvent } from 'react'
import hourglass from '@/assets/img/icon-hourglass.webp'
import plug from '@/assets/img/icon-plug.webp'
import sealed from '@/assets/img/icon-sealed.webp'
import { useI18n } from '@/shared/i18n/I18nContext'
import styles from './Principles.module.css'

const ICONS = [sealed, hourglass, plug]

// карточка слегка поворачивается за курсором, а тень на фото «уходит» в обратную сторону
const tilt = (e: PointerEvent<HTMLElement>) => {
  const el = e.currentTarget
  const r = el.getBoundingClientRect()
  const x = (e.clientX - r.left) / r.width - 0.5
  const y = (e.clientY - r.top) / r.height - 0.5
  el.style.setProperty('--rx', `${(-y * 8).toFixed(2)}deg`)
  el.style.setProperty('--ry', `${(x * 10).toFixed(2)}deg`)
  el.style.setProperty('--mx', `${(-x * 14).toFixed(1)}px`)
  el.style.setProperty('--my', `${(-y * 14).toFixed(1)}px`)
}

const reset = (e: PointerEvent<HTMLElement>) => {
  const el = e.currentTarget
  ;['--rx', '--ry', '--mx', '--my'].forEach((p) => el.style.removeProperty(p))
}

const Principles = () => {
  const { t } = useI18n()
  return (
    <section id="offline" className={styles.section}>
      <div className={styles.head} data-reveal>
        <span className={`${styles.badge} mono`}>{t.principles.badge}</span>
        <h2 className="display">{t.principles.title}</h2>
      </div>
      <div className={styles.grid} data-stagger>
        {t.principles.items.map((item, i) => (
          <article key={i} className={styles.card} onPointerMove={tilt} onPointerLeave={reset} data-reveal>
            <div className={styles.media}>
              <img src={ICONS[i]} alt="" loading="lazy" />
            </div>
            <span className={`${styles.num} mono`}>0{i + 1}</span>
            <h3>{item.title}</h3>
            <p>{item.text}</p>
          </article>
        ))}
      </div>
    </section>
  )
}

export default Principles
