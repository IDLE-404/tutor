import { useEffect, useRef, useState } from 'react'
import { useI18n } from '@/shared/i18n/I18nContext'
import { examples } from '@/shared/tutor/examples'
import type { Example } from '@/shared/tutor/types'
import circuit from '@/assets/img/card-circuit.webp'
import compass from '@/assets/img/card-compass.webp'
import flask from '@/assets/img/card-flask2.webp'
import pendulum from '@/assets/img/card-pendulum.webp'
import road from '@/assets/img/steppe-wide.webp'
import steps from '@/assets/img/card-steps.webp'
import DemoWindow from './DemoWindow'
import TerminalDemo from './TerminalDemo'
import styles from './Scenarios.module.css'

// Концепция подачи как у Dimension: слева список сценариев, справа «живой» экран продукта в каждом из них.
const PAIRS: [number, number][] = [
  [74, 550],
  [5, 196],
  [27, 150],
  [140, 197],
  [33, 7],
]

const BACKDROPS = [compass, pendulum, flask, circuit, steps, road]

const byId = (id: number) => examples.find((e) => e.id === id) as Example

const Scenarios = () => {
  const { t, lang } = useI18n()
  const [active, setActive] = useState(-1)
  const [progress, setProgress] = useState(0)
  const panelRefs = useRef<(HTMLDivElement | null)[]>([])

  const records = PAIRS.map(([ru, kk]) => byId(lang === 'kk' ? kk : ru))

  useEffect(() => {
    let raf = 0
    const update = () => {
      raf = 0
      const mid = window.innerHeight * 0.5
      let current = -1
      let prog = 0
      panelRefs.current.forEach((el, i) => {
        if (!el) return
        const r = el.getBoundingClientRect()
        if (r.top <= mid) {
          current = i
          prog = Math.min(1, Math.max(0, (mid - r.top) / r.height))
        }
      })
      setActive(current)
      setProgress(prog)
    }
    const onScroll = () => {
      if (!raf) raf = requestAnimationFrame(update)
    }
    raf = requestAnimationFrame(update)
    window.addEventListener('scroll', onScroll, { passive: true })
    window.addEventListener('resize', onScroll)
    return () => {
      cancelAnimationFrame(raf)
      window.removeEventListener('scroll', onScroll)
      window.removeEventListener('resize', onScroll)
    }
  }, [])

  const jump = (i: number) => panelRefs.current[i]?.scrollIntoView({ behavior: 'smooth', block: 'center' })

  return (
    <section id="scenarios" className={styles.section}>
      <div className={styles.head} data-reveal>
        <span className={`${styles.badge} mono`}>{t.scenarios.badge}</span>
        <h2 className="display">{t.scenarios.title}</h2>
        <p>{t.scenarios.text}</p>
      </div>

      <div className={styles.body}>
        <aside className={styles.list}>
          <ol>
            {t.scenarios.items.map((item, i) => (
              <li key={item.title} className={i === active ? styles.current : ''}>
                <button type="button" onClick={() => jump(i)}>
                  <span className={`${styles.num} mono`}>0{i + 1}</span>
                  <span className={styles.itemText}>
                    <strong>{item.title}</strong>
                    <small>{item.note}</small>
                  </span>
                  <span className={styles.track} aria-hidden>
                    <i style={{ transform: `scaleY(${i < active ? 1 : i === active ? progress : 0})` }} />
                  </span>
                </button>
              </li>
            ))}
          </ol>
        </aside>

        <div className={styles.panels}>
          {t.scenarios.items.map((item, i) => (
            <div
              key={item.title}
              ref={(el) => {
                panelRefs.current[i] = el
              }}
              className={`${styles.panel} ${i === active ? styles.panelActive : ''}`}
            >
              <div className={styles.mobileTitle}>
                <span className="mono">0{i + 1}</span> {item.title}
              </div>
              <div className={styles.frame}>
                <img className={styles.backdrop} src={BACKDROPS[i]} alt="" loading="lazy" />
                {i < records.length ? (
                  <DemoWindow key={`${records[i].id}-${i === active}`} record={records[i]} active={i === active} />
                ) : (
                  <TerminalDemo key={`term-${i === active}`} active={i === active} />
                )}
              </div>
            </div>
          ))}
        </div>
      </div>
    </section>
  )
}

export default Scenarios
