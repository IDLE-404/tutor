import { useMemo, useState, type PointerEvent } from 'react'
import { useI18n } from '@/shared/i18n/I18nContext'
import type { Visual } from '@/shared/tutor/visuals'
import styles from './Visuals.module.css'

type Plot = Extract<Visual, { kind: 'plot' }>

const W = 560
const H = 280
const PAD = { l: 44, r: 16, t: 16, b: 28 }

const niceStep = (span: number, target: number) => {
  const raw = span / target
  const pow = 10 ** Math.floor(Math.log10(raw))
  const n = raw / pow
  return (n < 1.5 ? 1 : n < 3.5 ? 2 : n < 7.5 ? 5 : 10) * pow
}

const fmt = (v: number) => {
  const a = Math.abs(v)
  const s = a >= 1000 ? v.toFixed(0) : a >= 10 ? v.toFixed(1) : v.toFixed(2)
  return s.replace(/\.0+$|(\.\d*?)0+$/, '$1').replace('.', ',').replace('-', '−')
}

const FunctionPlot = ({ v }: { v: Plot }) => {
  const { t } = useI18n()
  const [hover, setHover] = useState<number | null>(null)

  const geo = useMemo(() => {
    const [x0, x1] = v.domain
    const N = 360
    const pts: { x: number; y: number }[] = []
    for (let i = 0; i <= N; i++) {
      const x = x0 + ((x1 - x0) * i) / N
      let y = NaN
      try {
        y = v.fn({ x })
      } catch {
        y = NaN
      }
      pts.push({ x, y })
    }
    const ys = pts.map((p) => p.y).filter(Number.isFinite).sort((a, b) => a - b)
    if (ys.length < 10) return null
    let lo = ys[Math.floor(ys.length * 0.02)]
    let hi = ys[Math.ceil(ys.length * 0.98) - 1]
    if (lo > 0 && lo < (hi - lo) * 0.3) lo = 0
    if (hi < 0 && -hi < (hi - lo) * 0.3) hi = 0
    if (hi - lo < 1e-9) {
      hi += 1
      lo -= 1
    }
    const pad = (hi - lo) * 0.1
    lo -= pad
    hi += pad
    const sx = (x: number) => PAD.l + ((x - x0) / (x1 - x0)) * (W - PAD.l - PAD.r)
    const sy = (y: number) => PAD.t + ((hi - y) / (hi - lo)) * (H - PAD.t - PAD.b)

    let d = ''
    let pen = false
    for (const p of pts) {
      const ok = Number.isFinite(p.y) && p.y > lo - (hi - lo) && p.y < hi + (hi - lo)
      if (!ok) {
        pen = false
        continue
      }
      d += `${pen ? 'L' : 'M'}${sx(p.x).toFixed(1)} ${sy(p.y).toFixed(1)} `
      pen = true
    }

    let area = ''
    if (v.shade) {
      const [a, b] = v.shade
      const inside = pts.filter((p) => p.x >= a - 1e-9 && p.x <= b + 1e-9 && Number.isFinite(p.y))
      if (inside.length) {
        const base = sy(Math.min(Math.max(0, lo), hi))
        area = `M${sx(inside[0].x)} ${base} ` + inside.map((p) => `L${sx(p.x).toFixed(1)} ${sy(Math.min(hi, Math.max(lo, p.y))).toFixed(1)}`).join(' ') + ` L${sx(inside[inside.length - 1].x)} ${base} Z`
      }
    }

    const xs = niceStep(x1 - x0, 6)
    const yst = niceStep(hi - lo, 5)
    const xTicks: number[] = []
    for (let x = Math.ceil(x0 / xs) * xs; x <= x1 + 1e-9; x += xs) xTicks.push(Math.round(x / xs) * xs)
    const yTicks: number[] = []
    for (let y = Math.ceil(lo / yst) * yst; y <= hi + 1e-9; y += yst) yTicks.push(Math.round(y / yst) * yst)
    // значение, которое после округления совпадает с ответом, или лежит к нему ближе шага сетки, не выводим
    const near = (val: number, step: number) =>
      v.hide(val) || v.hide(Number(fmt(val).replace(',', '.').replace('−', '-'))) || (v.answer !== null && Math.abs(val - v.answer) < step)
    // если хоть одна подпись оси совпала бы с ответом, убираем подписи этой оси целиком: пробел в ряду тоже подсказка
    const yLabels = !yTicks.some((y) => near(y, yst / 2))
    const xLabels = !xTicks.some((x) => near(x, xs / 2))
    return { pts, d, area, sx, sy, xTicks, yTicks, lo, hi, x0, x1, near, yst, yLabels, xLabels }
  }, [v])

  if (!geo) return null
  const { sx, sy } = geo

  const onMove = (e: PointerEvent<SVGSVGElement>) => {
    const r = e.currentTarget.getBoundingClientRect()
    const px = ((e.clientX - r.left) / r.width) * W
    const x = geo.x0 + ((px - PAD.l) / (W - PAD.l - PAD.r)) * (geo.x1 - geo.x0)
    setHover(x < geo.x0 || x > geo.x1 ? null : x)
  }

  let hy: number | null = null
  if (hover !== null) {
    try {
      hy = v.fn({ x: hover })
    } catch {
      hy = null
    }
  }
  const hyOk = hy !== null && Number.isFinite(hy) && hy >= geo.lo && hy <= geo.hi
  // рядом с ответом показываем то же «—», что и за пределами графика, чтобы прочерк не работал как подсказка
  const masked = hy !== null && geo.near(hy, geo.yst)

  return (
    <div className={styles.plot}>
      <div className={`${styles.plotLabel} mono`}>{v.label}</div>
      <svg viewBox={`0 0 ${W} ${H}`} onPointerMove={onMove} onPointerLeave={() => setHover(null)} role="img" aria-label={v.label}>
        {geo.yTicks.map((y) => (
          <g key={`y${y}`}>
            <line x1={PAD.l} x2={W - PAD.r} y1={sy(y)} y2={sy(y)} className={y === 0 ? styles.axis : styles.grid} />
            <text x={PAD.l - 6} y={sy(y) + 3} textAnchor="end" className={styles.tick}>
              {geo.yLabels ? fmt(y) : ''}
            </text>
          </g>
        ))}
        {geo.xTicks.map((x) => (
          <g key={`x${x}`}>
            <line y1={PAD.t} y2={H - PAD.b} x1={sx(x)} x2={sx(x)} className={x === 0 ? styles.axis : styles.grid} />
            <text x={sx(x)} y={H - PAD.b + 16} textAnchor="middle" className={styles.tick}>
              {geo.xLabels ? fmt(x) : ''}
            </text>
          </g>
        ))}
        {geo.area && <path d={geo.area} className={styles.area} />}
        <path d={geo.d} className={styles.curve} pathLength={1} />
        {v.point !== null && (
          <line x1={sx(v.point)} x2={sx(v.point)} y1={PAD.t} y2={H - PAD.b} className={styles.pointLine} />
        )}
        {hover !== null && hyOk && hy !== null && (
          <g>
            <line x1={sx(hover)} x2={sx(hover)} y1={PAD.t} y2={H - PAD.b} className={styles.cross} />
            <circle cx={sx(hover)} cy={sy(hy)} r={4.5} className={styles.dot} />
          </g>
        )}
      </svg>
      <div className={`${styles.readout} mono`}>
        {hover !== null ? (
          <>
            x = {fmt(hover)} · y = {hyOk && hy !== null && !masked ? fmt(hy) : '—'}
          </>
        ) : (
          <span>
            {t.tutor.visuals.plotHint}
            {v.shade && ` · ${t.tutor.visuals.area}`}
            {v.point !== null && ` · ${t.tutor.visuals.point}: x = ${fmt(v.point)}`}
          </span>
        )}
      </div>
    </div>
  )
}

export default FunctionPlot
