import { useEffect, useRef, useState } from 'react'
import { useI18n } from '@/shared/i18n/I18nContext'
import styles from './Pipeline.module.css'

// Четыре узла на одной нити. По нити бежит бусина: в узле «проверка утечки» она делает петлю —
// так выглядит перегенерация, если ответ проскочил в текст.

const SNIPPETS = [
  '{ "task": …,\n  "correct_answer": "1728",\n  "student_answer": "864" }',
  'llama-server\n  /completion\n  json_schema ✓',
  'leaks_answer(text, "1728")\n→ False',
  '{ "diagnosis": …,\n  "hint_steps": [3],\n  "check_question": … }',
]

// узлы на x = 150, 450, 750, 1050; после третьего — петля перегенерации
const PATH =
  'M 20 60 C 80 60, 100 60, 150 60 S 300 20, 450 60 S 620 100, 750 60 C 800 36, 836 20, 836 46 C 836 74, 790 84, 772 66 C 760 54, 800 60, 840 62 S 980 60, 1050 60 L 1180 60'
const NODE_X = [150, 450, 750, 1050]

const Pipeline = () => {
  const { t } = useI18n()
  const pathRef = useRef<SVGPathElement>(null)
  const beadRef = useRef<SVGGElement>(null)
  const wrapRef = useRef<HTMLDivElement>(null)
  const reduced = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches
  const [active, setActive] = useState(() => (reduced() ? 3 : -1))
  const [lit, setLit] = useState<boolean[]>(() => NODE_X.map(() => reduced()))

  useEffect(() => {
    const path = pathRef.current
    const bead = beadRef.current
    const wrap = wrapRef.current
    if (!path || !bead || !wrap) return
    const L = path.getTotalLength()
    // доля длины пути, на которой бусина проходит каждый узел
    const marks = NODE_X.map((x) => {
      let best = 0
      let bestD = Infinity
      for (let s = 0; s <= 400; s++) {
        const pt = path.getPointAtLength((s / 400) * L)
        const d = Math.abs(pt.x - x) + Math.abs(pt.y - 60) * 0.5
        if (d < bestD) {
          bestD = d
          best = s / 400
        }
      }
      return best
    })

    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    let raf = 0
    let running = false
    let t0 = performance.now()
    // цикл без скачка: бусина идёт по нити, задерживается на ответе,
    // потом нить «протягивается» дальше и уходит за край, а новая бусина появляется в начале
    const DURATION = 10000
    const TRAVEL = 0.66
    const HOLD = 0.78
    const ease = (x: number) => 0.5 - 0.5 * Math.cos(Math.PI * Math.min(1, Math.max(0, x)))
    let litKey = ''

    const tick = (now: number) => {
      const f = ((now - t0) % DURATION) / DURATION
      let head = 1
      let tail = 0
      let fade = 1
      let current = 3
      if (f < TRAVEL) {
        head = ease(f / TRAVEL)
        fade = Math.min(1, f / 0.04)
        current = -1
        marks.forEach((m, i) => {
          if (head >= m - 0.005) current = i
        })
      } else if (f >= HOLD) {
        tail = ease((f - HOLD) / (1 - HOLD))
        fade = 1 - tail
        current = -1
      }
      const pt = path.getPointAtLength(head * L)
      bead.setAttribute('transform', `translate(${pt.x.toFixed(1)} ${pt.y.toFixed(1)})`)
      bead.style.opacity = fade.toFixed(3)
      path.style.strokeDasharray = `${Math.max(0, head - tail).toFixed(4)} 2`
      path.style.strokeDashoffset = `${(-tail).toFixed(4)}`
      const nextLit = marks.map((m) => head >= m - 0.005 && tail <= m + 0.005)
      const key = nextLit.join()
      if (key !== litKey) {
        litKey = key
        setLit(nextLit)
      }
      setActive((prev) => (prev === current ? prev : current))
      if (running) raf = requestAnimationFrame(tick)
    }

    if (reduce) return

    const io = new IntersectionObserver(([e]) => {
      if (e.isIntersecting && !running) {
        running = true
        t0 = performance.now()
        raf = requestAnimationFrame(tick)
      } else if (!e.isIntersecting) {
        running = false
        cancelAnimationFrame(raf)
      }
    })
    io.observe(wrap)
    return () => {
      running = false
      cancelAnimationFrame(raf)
      io.disconnect()
    }
  }, [])

  return (
    <section id="how" className={styles.section}>
      <div className={styles.head} data-reveal>
        <span className={`${styles.badge} mono`}>{t.pipeline.badge}</span>
        <h2 className="display">{t.pipeline.title}</h2>
        <p>{t.pipeline.text}</p>
      </div>

      <div ref={wrapRef} className={styles.wrap}>
        <svg className={styles.thread} viewBox="0 0 1200 120" aria-hidden>
          <path d={PATH} className={styles.base} />
          <path ref={pathRef} d={PATH} className={styles.live} pathLength={1} />
          {NODE_X.map((x, i) => (
            <circle key={x} cx={x} cy={60} r={7} className={lit[i] ? styles.dotOn : styles.dot} />
          ))}
          <g ref={beadRef}>
            <circle r={9} className={styles.halo} />
            <circle r={4.5} className={styles.bead} />
          </g>
        </svg>

        <ol className={styles.nodes}>
          {t.pipeline.nodes.map((node, i) => (
            <li key={node.title} className={i === active ? styles.current : lit[i] ? styles.passed : ''}>
              <span className={`${styles.num} mono`}>0{i + 1}</span>
              <h3>{node.title}</h3>
              <p>{node.text}</p>
              <pre className="mono">{SNIPPETS[i]}</pre>
            </li>
          ))}
        </ol>
      </div>
    </section>
  )
}

export default Pipeline
