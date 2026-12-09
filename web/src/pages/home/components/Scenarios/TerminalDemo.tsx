import { useEffect, useState } from 'react'
import { useI18n } from '@/shared/i18n/I18nContext'
import styles from './TerminalDemo.module.css'

const COMMAND = 'docker run --rm --network=evalnet --cpuset-cpus=0-3 --cpus=4 --memory=8g --memory-swap=8g --read-only team-image'

/** Тёмный терминал из xAI: команда запуска жюри набирается, потом по строке выходит лог. */
const TerminalDemo = ({ active }: { active: boolean }) => {
  const { t } = useI18n()
  const [typed, setTyped] = useState(0)
  const [lines, setLines] = useState(0)

  useEffect(() => {
    if (!active) return
    const timers: number[] = []
    let ms = 300
    for (let i = 1; i <= COMMAND.length; i += 3) {
      ms += 22
      const v = Math.min(i + 2, COMMAND.length)
      timers.push(window.setTimeout(() => setTyped(v), ms))
    }
    t.scenarios.offlineLines.forEach((_, i) => {
      ms += 520
      timers.push(window.setTimeout(() => setLines(i + 1), ms))
    })
    return () => timers.forEach(clearTimeout)
  }, [active, t])

  return (
    <div className={`${styles.term} mono`}>
      <div className={styles.dots}>
        <i />
        <i />
        <i />
      </div>
      <p>
        <span className={styles.prompt}>$</span> {COMMAND.slice(0, typed)}
        {typed < COMMAND.length && <i className={styles.caret} />}
      </p>
      {t.scenarios.offlineLines.slice(0, lines).map((line, i) => (
        <p key={line} className={i === t.scenarios.offlineLines.length - 1 ? styles.ok : styles.dim}>
          {i === t.scenarios.offlineLines.length - 1 ? '→ ' : '# '}
          {line}
        </p>
      ))}
    </div>
  )
}

export default TerminalDemo
