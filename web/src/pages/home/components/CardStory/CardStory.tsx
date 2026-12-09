import { useEffect, useMemo, useRef, useState } from 'react'
import { FiArrowRight, FiArrowDown } from 'react-icons/fi'
import { ButtonLink } from '@/components/Button/Button'
import { useI18n } from '@/shared/i18n/I18nContext'
import mark from '@/assets/img/mark-sm.png'
import Preloader from '../Preloader/Preloader'
import { buildCards, photos, type StoryCard } from './cards'
import styles from './CardStory.module.css'

// Три акта по скроллу: вихрь карточек → вращающийся барабан → наклонная стена.
// Позиции считаются в одном rAF-цикле и пишутся прямо в style.transform, без ре-рендеров React.

type Pose = { x: number; y: number; z: number; rx: number; ry: number; rz: number; s: number }

const clamp = (v: number, a = 0, b = 1) => Math.min(b, Math.max(a, v))
const smooth = (a: number, b: number, v: number) => {
  const t = clamp((v - a) / (b - a))
  return t * t * (3 - 2 * t)
}
const mix = (a: Pose, b: Pose, t: number): Pose => ({
  x: a.x + (b.x - a.x) * t,
  y: a.y + (b.y - a.y) * t,
  z: a.z + (b.z - a.z) * t,
  rx: a.rx + (b.rx - a.rx) * t,
  ry: a.ry + (b.ry - a.ry) * t,
  rz: a.rz + (b.rz - a.rz) * t,
  s: a.s + (b.s - a.s) * t,
})

// детерминированный «рандом», чтобы раскладка не прыгала между рендерами
const rand = (i: number, salt: number) => {
  const x = Math.sin(i * 127.1 + salt * 311.7) * 43758.5453
  return x - Math.floor(x)
}

const Card = ({ card }: { card: StoryCard }) => {
  switch (card.kind) {
    case 'photo':
      return <img src={card.src} alt="" loading="eager" decoding="async" draggable={false} />
    case 'task':
      // короткая строка — это формула: крупно, как на доске
      return card.text.length <= 26 ? (
        <p className={`${styles.ui} ${styles.uiFormula}`}>
          <span className="mono">f</span>
          {card.text}
        </p>
      ) : (
        <p className={`${styles.ui} ${styles.uiTask} mono`}>{card.text}</p>
      )
    case 'diag':
      return (
        <div className={`${styles.ui} ${styles.uiDiag}`}>
          <span className="mono">{card.label}</span>
          <p>{card.text}</p>
        </div>
      )
    case 'step':
      return (
        <div className={`${styles.ui} ${styles.uiStep}`}>
          <span className="mono">{card.label}</span>
          <p>{card.text}</p>
          <i />
        </div>
      )
    case 'question':
      return (
        <div className={`${styles.ui} ${styles.uiQuestion}`}>
          <span className="mono">{card.label}</span>
          <p className="serif">{card.text}</p>
        </div>
      )
    case 'json':
      return (
        <pre className={`${styles.ui} ${styles.uiJson} mono`}>
          <span className={styles.dots}>
            <i />
            <i />
            <i />
          </span>
          {'{\n  "diagnosis": "…",\n  "hint_steps": [\n    "…", "…", "…"\n  ],\n  "check_question": "…"\n}'}
        </pre>
      )
  }
}

const CardStory = () => {
  const { t, lang } = useI18n()
  const sectionRef = useRef<HTMLElement>(null)
  const stageRef = useRef<HTMLDivElement>(null)
  const cardRefs = useRef<(HTMLDivElement | null)[]>([])
  const act1Ref = useRef<HTMLDivElement>(null)
  const leftRef = useRef<HTMLSpanElement>(null)
  const rightRef = useRef<HTMLSpanElement>(null)
  const act2Ref = useRef<HTMLDivElement>(null)
  const act3Ref = useRef<HTMLDivElement>(null)
  const veilRef = useRef<HTMLDivElement>(null)

  // экран загрузки: пока он закрывает сцену, картинки и шрифты декодируются,
  // а 3D-слои карточек уже отрисованы под ним — поэтому сцена открывается без рывков
  const [progress, setProgress] = useState(0)
  const [ready, setReady] = useState(false)
  const [loaderGone, setLoaderGone] = useState(false)
  const readyAt = useRef(0)

  useEffect(() => {
    let alive = true
    if ('scrollRestoration' in history) history.scrollRestoration = 'manual'
    window.scrollTo(0, 0)
    const root = document.documentElement
    root.style.overflow = 'hidden'

    const decode = (src: string) => {
      const img = new Image()
      img.src = src
      return img.decode().catch(() => undefined)
    }
    const tasks: Promise<unknown>[] = [...photos.map(decode), decode(mark), document.fonts.ready]
    let done = 0
    const tick = () => alive && setProgress(++done / tasks.length)
    const minTime = new Promise((r) => setTimeout(r, 1700))
    const maxTime = new Promise((r) => setTimeout(r, 9000)) // медленная сеть: не держим человека вечно

    Promise.race([Promise.all([...tasks.map((t) => t.then(tick)), minTime]), maxTime]).then(() => {
      if (!alive) return
      setProgress(1)
      // два кадра под закрытым экраном, чтобы браузер успел собрать слои
      requestAnimationFrame(() =>
        requestAnimationFrame(() => {
          if (!alive) return
          readyAt.current = performance.now() + 350
          setReady(true)
          window.setTimeout(() => {
            root.style.overflow = ''
            if (alive) setLoaderGone(true)
          }, 1300)
        }),
      )
    })
    return () => {
      alive = false
      root.style.overflow = ''
    }
  }, [])

  const cards = useMemo(
    () => buildCards(lang, { diag: t.tutor.diagnosis, step: t.tutor.step, check: t.tutor.check }),
    [lang, t],
  )

  useEffect(() => {
    const section = sectionRef.current
    const stage = stageRef.current
    if (!section || !stage) return

    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    let W = window.innerWidth
    let H = window.innerHeight
    let raf = 0
    let running = false
    let p = 0
    let last = performance.now()
    const start = performance.now()
    const n = cards.length
    // последние записанные значения: не трогаем DOM, если ничего не поменялось
    let lastA1 = -1
    let lastA2 = -1
    let lastA3 = -1

    // ширину карточки ставим только при ресайзе: смена CSS-переменной на предке
    // каждый кадр заставляла браузер пересчитывать стили всех 36 карточек
    const setCardWidth = () => stage.style.setProperty('--card-w', `${W < 720 ? 96 : 150}px`)
    setCardWidth()

    const onResize = () => {
      W = window.innerWidth
      H = window.innerHeight
      setCardWidth()
    }

    const target = () => {
      const rect = section.getBoundingClientRect()
      const total = rect.height - H
      return total > 0 ? clamp(-rect.top / total) : 0
    }

    const frame = (now: number) => {
      // при reduced motion сцена стоит: ни вращения, ни дрейфа
      const time = reduce ? 0 : (now - start) / 1000
      const goal = reduce ? 1 : target()
      // сглаживание не зависит от FPS: на 60 и на 144 Гц сцена идёт с одной скоростью
      const dt = Math.min(0.05, (now - last) / 1000)
      last = now
      p += (goal - p) * (1 - Math.exp(-dt * 2.6))
      if (Math.abs(goal - p) < 0.0004) p = goal
      // вступление после экрана загрузки: 0 — всё собрано в центре, 1 — вихрь
      const introT = readyAt.current ? (now - readyAt.current) / 1000 : -1

      const mobile = W < 720
      const cw = mobile ? 96 : 150

      // веса актов
      const toBarrel = smooth(0.24, 0.42, p)
      const toWall = smooth(0.58, 0.74, p)

      // общие параметры
      const R = (cw * (mobile ? 0.78 : 0.66) * n) / (2 * Math.PI)
      const spin = time * 0.12 + p * 4.5

      for (let i = 0; i < n; i++) {
        const el = cardRefs.current[i]
        if (!el) continue

        // акт 1: вихрь — карточки разбросаны по спирали вокруг центра и летят на зрителя
        const a = i * 2.39996 + time * 0.05 + p * 2.2
        const r = 0.28 + rand(i, 1) * 0.78
        const vortex: Pose = {
          x: Math.cos(a) * r * W * 0.52,
          y: Math.sin(a) * r * H * 0.5 + (rand(i, 2) - 0.5) * 80,
          z: -1100 + rand(i, 3) * 1000 + p * 1100,
          rx: (rand(i, 4) - 0.5) * 50 + Math.sin(time * 0.7 + i) * 8,
          ry: (rand(i, 5) - 0.5) * 70 + Math.cos(time * 0.5 + i) * 10,
          rz: (rand(i, 6) - 0.5) * 60 + Math.sin(a) * 18,
          s: 0.62 + rand(i, 7) * 0.4,
        }

        // акт 2: барабан — плотное кольцо, развёрнутое наружу, камера чуть сверху
        const phi = (i / n) * Math.PI * 2 + spin
        const tilt = (16 * Math.PI) / 180
        const bz = Math.cos(phi) * R
        const barrel: Pose = {
          x: Math.sin(phi) * R,
          y: -bz * Math.sin(tilt) + (mobile ? -10 : -20),
          z: bz * Math.cos(tilt) - R * 1.05,
          rx: -16,
          // держим угол в (−180°, 180°], иначе при смешивании с другими актами карточки крутятся по несколько оборотов
          ry: ((((phi * 180) / Math.PI + 180) % 360) + 360) % 360 - 180,
          rz: 0,
          s: 1,
        }

        // акт 3: стена — сетка 6×6, наклонённая к зрителю, слева от текста
        const cols = 6
        const gx = (i % cols) - (cols - 1) / 2
        const gy = Math.floor(i / cols) - (Math.ceil(n / cols) - 1) / 2
        const drift = ((time * 10 + p * 200) % (cw * 1.42)) - cw * 0.71
        const wx = gx * cw * 1.14
        const wy = gy * cw * 1.42 - drift
        // поворачиваем плоскость: наклон к зрителю и разворот по диагонали
        const ax = (52 * Math.PI) / 180
        const az = (-28 * Math.PI) / 180
        const rxv = wx * Math.cos(az) - wy * Math.sin(az)
        const ryv = wx * Math.sin(az) + wy * Math.cos(az)
        const wall: Pose = {
          x: rxv + (mobile ? 0 : -W * 0.23),
          y: ryv * Math.cos(ax) + (mobile ? -H * 0.18 : 0),
          z: ryv * Math.sin(ax) - 260,
          rx: 52,
          ry: 0,
          rz: -28,
          s: mobile ? 0.9 : 0.86,
        }

        // карточки вылетают из центра по очереди, с небольшой задержкой друг за другом
        const ci = reduce ? 1 : introT < 0 ? 0 : clamp((introT - (i % 18) * 0.045) / 1.6)
        const e = 1 - (1 - ci) ** 3
        if (e < 1) {
          const seed: Pose = { x: 0, y: 0, z: -1600, rx: 0, ry: 0, rz: (rand(i, 8) - 0.5) * 120, s: 0.35 }
          Object.assign(vortex, mix(seed, vortex, e))
        }

        let pose = mix(vortex, barrel, toBarrel)
        pose = mix(pose, wall, toWall)
        // порядок осей X·Y·Z: для стены это ровно поворот плоскости (наклон после разворота)
        el.style.transform = `translate3d(${pose.x.toFixed(1)}px, ${pose.y.toFixed(1)}px, ${pose.z.toFixed(1)}px) rotateX(${pose.rx.toFixed(2)}deg) rotateY(${pose.ry.toFixed(2)}deg) rotateZ(${pose.rz.toFixed(2)}deg) scale(${pose.s.toFixed(3)})`
      }

      // тексты актов
      const a1 = 1 - smooth(0.12, 0.26, p)
      const a2 = smooth(0.34, 0.44, p) * (1 - smooth(0.54, 0.62, p))
      const a3 = smooth(0.7, 0.82, p)
      if (act1Ref.current && Math.abs(a1 - lastA1) > 0.001) {
        lastA1 = a1
        act1Ref.current.style.opacity = a1.toFixed(3)
        act1Ref.current.style.visibility = a1 < 0.01 ? 'hidden' : 'visible'
        const spread = (1 - a1) * 14
        if (leftRef.current) leftRef.current.style.transform = `translate3d(${-spread}vw, 0, 0)`
        if (rightRef.current) rightRef.current.style.transform = `translate3d(${spread}vw, 0, 0)`
      }
      if (act2Ref.current && Math.abs(a2 - lastA2) > 0.001) {
        lastA2 = a2
        act2Ref.current.style.opacity = a2.toFixed(3)
        act2Ref.current.style.transform = `translate3d(0, ${(1 - a2) * 24}px, 0)`
      }
      if (act3Ref.current && Math.abs(a3 - lastA3) > 0.001) {
        lastA3 = a3
        if (veilRef.current) veilRef.current.style.opacity = a3.toFixed(3)
        act3Ref.current.style.opacity = a3.toFixed(3)
        act3Ref.current.style.transform = `translate3d(0, ${(1 - a3) * 40}px, 0)`
        act3Ref.current.style.pointerEvents = a3 > 0.5 ? 'auto' : 'none'
      }

      if (running) raf = requestAnimationFrame(frame)
    }

    const io = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting && !running) {
        running = true
        raf = requestAnimationFrame(frame)
      } else if (!entry.isIntersecting && running) {
        running = false
        cancelAnimationFrame(raf)
      }
    })
    io.observe(section)
    window.addEventListener('resize', onResize)
    raf = requestAnimationFrame(frame)
    running = true

    return () => {
      running = false
      cancelAnimationFrame(raf)
      io.disconnect()
      window.removeEventListener('resize', onResize)
    }
  }, [cards])

  return (
    <section ref={sectionRef} className={`${styles.story} ${ready ? styles.ready : ''}`} aria-label={t.hero.left + ' ' + t.hero.rightPre + ' ' + t.hero.rightWord}>
      <div ref={stageRef} className={styles.stage}>
        <div className={styles.orb} aria-hidden />

        <div ref={act1Ref} className={styles.act1}>
          <h1 className={`${styles.title} display`}>
            <span ref={leftRef} className={styles.left}>
              <span className={styles.rise}>{t.hero.left}</span>
            </span>
            <span ref={rightRef} className={styles.right}>
              <span className={styles.rise} style={{ animationDelay: '0.12s' }}>
              {t.hero.rightPre && <>{t.hero.rightPre} </>}
              <em className={`${styles.word} serif`}>
                {t.hero.rightWord}
                <svg className={styles.thread} viewBox="0 0 220 40" preserveAspectRatio="none" aria-hidden>
                  <path d="M4 26 C 30 6, 52 38, 80 22 S 130 8, 150 24 S 196 34, 216 14" pathLength={1} />
                </svg>
              </em>
              </span>
            </span>
          </h1>
          <p className={styles.lead}>{t.hero.lead}</p>
          <span className={`${styles.scroll} mono`}>
            {t.hero.scroll} <FiArrowDown />
          </span>
        </div>

        <div className={styles.world} aria-hidden>
          {cards.map((card, i) => (
            <div
              key={`${lang}-${i}`}
              ref={(el) => {
                cardRefs.current[i] = el
              }}
              className={`${styles.card} ${card.kind === 'photo' ? styles.photo : ''} ${card.kind === 'json' ? styles.dark : ''}`}
            >
              <Card card={card} />
            </div>
          ))}
        </div>

        <div ref={veilRef} className={styles.veil} aria-hidden />

        <div ref={act2Ref} className={`${styles.act2} mono`}>
          {t.hero.act2.map((s) => (
            <span key={s}>{s}</span>
          ))}
        </div>

        <div ref={act3Ref} className={styles.act3}>
          <span className={`${styles.badge} mono`}>{t.hero.wallBadge}</span>
          <h2 className="display">{t.hero.wallTitle}</h2>
          <p>{t.hero.wallText}</p>
          <div className={styles.actions}>
            <ButtonLink to="/tutor">
              {t.hero.try}
              <FiArrowRight />
            </ButtonLink>
            <ButtonLink to="#how" variant="ghost">
              {t.hero.how}
            </ButtonLink>
          </div>
        </div>
      </div>
      {!loaderGone && <Preloader progress={progress} leaving={ready} label={t.hero.loading} />}
    </section>
  )
}

export default CardStory
