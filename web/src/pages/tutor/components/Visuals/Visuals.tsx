import { useState } from 'react'
import { fmt, useI18n } from '@/shared/i18n/I18nContext'
import type { Visual } from '@/shared/tutor/visuals'
import FunctionPlot from './FunctionPlot'
import styles from './Visuals.module.css'

const SUP = '⁰¹²³⁴⁵⁶⁷⁸⁹'
const sup = (n: number) => String(n).replace(/\d/g, (d) => SUP[+d])
const DIGIT_VALUE = (d: string) => parseInt(d, 16)

const Given = ({ v }: { v: Extract<Visual, { kind: 'given' }> }) => {
  const { t } = useI18n()
  return (
    <div className={styles.given}>
      {v.items.map((item, i) => (
        <span key={i} className="mono" style={{ animationDelay: `${i * 70}ms` }}>
          <b>{item.sym}</b> = {item.value}
          {item.unit === '°' ? '°' : ` ${item.unit}`}
        </span>
      ))}
      {v.find && (
        <span className={`${styles.find} mono`} style={{ animationDelay: `${v.items.length * 70}ms` }}>
          {t.tutor.visuals.find}: <b>{v.find}</b> = ?
        </span>
      )}
    </div>
  )
}

const Loop = ({ v }: { v: Extract<Visual, { kind: 'loop' }> }) => {
  const { t } = useI18n()
  const offsets = v.rows.map((_, i) => v.rows.slice(0, i).reduce((a, b) => a + b, 0))
  return (
    <div className={styles.loop}>
      {v.rows.map((count, i) => (
        <div key={i} className={styles.loopRow}>
          <span className="mono">{fmt(t.tutor.visuals.loopRow, { v: v.outerVar, i })}</span>
          <div className={styles.cells}>
            {Array.from({ length: count }, (_, j) => (
              <i key={j} style={{ animationDelay: `${(offsets[i] + j) * 45}ms` }} />
            ))}
          </div>
        </div>
      ))}
      <p className={styles.hint}>{fmt(t.tutor.visuals.loopHint, { n: v.demoN, N: v.taskN })}</p>
    </div>
  )
}

const Digits = ({ v }: { v: Extract<Visual, { kind: 'digits' }> }) => {
  const { t } = useI18n()
  const n = v.digits.length
  return (
    <div>
      <div className={styles.digits}>
        {v.digits.map((d, i) => {
          const p = n - 1 - i
          return (
            <div key={i} className={styles.digit} style={{ animationDelay: `${i * 80}ms` }}>
              <b>{d}</b>
              {/[A-F]/.test(d) && <small className="mono">= {DIGIT_VALUE(d)}</small>}
              <span className="mono">
                × {v.base}
                {sup(p)}
              </span>
              <em className="mono">k = {p}</em>
            </div>
          )
        })}
      </div>
      <p className={styles.hint}>{t.tutor.visuals.digitsHint}</p>
    </div>
  )
}

const Bits = ({ v }: { v: Extract<Visual, { kind: 'bits' }> }) => {
  const { t } = useI18n()
  const [bits, setBits] = useState<number[]>(() => Array(v.width).fill(-1))
  return (
    <div>
      <div className={styles.bits} style={{ gridTemplateColumns: `repeat(${v.width}, minmax(0, 1fr))` }}>
        {bits.map((b, i) => (
          <button
            key={i}
            type="button"
            className={`${styles.bit} mono ${b >= 0 ? styles.bitSet : ''}`}
            aria-label={`2^${v.width - 1 - i}: ${b < 0 ? '·' : b}`}
            onClick={() => setBits((arr) => arr.map((x, j) => (j === i ? (x === 1 ? 0 : 1) : x)))}
          >
            <b>{b < 0 ? '·' : b}</b>
            <span>{2 ** (v.width - 1 - i)}</span>
          </button>
        ))}
      </div>
      <p className={styles.hint}>{t.tutor.visuals.bitsHint}</p>
    </div>
  )
}

const ArrayBars = ({ v }: { v: Extract<Visual, { kind: 'array' }> }) => {
  const { t } = useI18n()
  const max = Math.max(...v.values.map(Math.abs), 1)
  return (
    <div>
      <div className={styles.bars}>
        {v.values.map((x, i) => (
          <div key={i} className={styles.bar} style={{ animationDelay: `${i * 50}ms` }}>
            <i style={{ height: `${Math.max(6, (Math.abs(x) / max) * 100)}%` }} />
            <span className="mono">{x}</span>
          </div>
        ))}
      </div>
      <p className={styles.hint}>{t.tutor.visuals.arrayHint}</p>
    </div>
  )
}

const Visuals = ({ items }: { items: Visual[] }) => {
  const { t } = useI18n()
  if (!items.length) return null
  const title = (v: Visual) =>
    v.kind === 'given'
      ? t.tutor.visuals.given
      : v.kind === 'plot'
        ? t.tutor.visuals.plot
        : v.kind === 'loop'
          ? fmt(t.tutor.visuals.loop, { n: v.demoN })
          : v.kind === 'digits'
            ? t.tutor.visuals.digits
            : v.kind === 'bits'
              ? t.tutor.visuals.bits
              : t.tutor.visuals.array

  return (
    <div className={styles.visuals}>
      {items.map((v, i) => (
        <section key={i} className={styles.block}>
          <h4 className="mono">{title(v)}</h4>
          {v.kind === 'given' && <Given v={v} />}
          {v.kind === 'plot' && <FunctionPlot v={v} />}
          {v.kind === 'loop' && <Loop v={v} />}
          {v.kind === 'digits' && <Digits v={v} />}
          {v.kind === 'bits' && <Bits v={v} />}
          {v.kind === 'array' && <ArrayBars v={v} />}
        </section>
      ))}
    </div>
  )
}

export default Visuals
