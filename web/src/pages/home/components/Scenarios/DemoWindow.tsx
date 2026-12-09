import { useEffect, useState } from 'react'
import { FiCheck } from 'react-icons/fi'
import { useI18n } from '@/shared/i18n/I18nContext'
import type { Example } from '@/shared/tutor/types'
import styles from './DemoWindow.module.css'

// Мини-экран репетитора. Всё уже стоит на своих местах, анимация только включает элементы по очереди,
// поэтому высота окна не прыгает.

const STAGE = { typing: 1, click: 2, thinking: 3, diagnosis: 4, steps: 5 }

const DemoWindow = ({ record, active }: { record: Example; active: boolean }) => {
  const { t } = useI18n()
  const [stage, setStage] = useState(0)
  const [typed, setTyped] = useState(0)
  const steps = record.ref.hint_steps
  const last = STAGE.steps + steps.length // проверочный вопрос

  useEffect(() => {
    // сброс делает родитель через key: при каждой активации окно монтируется заново
    if (!active) return
    const timers: number[] = []
    const at = (ms: number, fn: () => void) => timers.push(window.setTimeout(fn, ms))
    let ms = 500
    at(ms, () => setStage(STAGE.typing))
    for (let i = 1; i <= record.student_answer.length; i++) {
      ms += 90
      at(ms, () => setTyped(i))
    }
    at((ms += 500), () => setStage(STAGE.click))
    at((ms += 650), () => setStage(STAGE.thinking))
    at((ms += 1100), () => setStage(STAGE.diagnosis))
    for (let i = 0; i <= steps.length; i++) at((ms += 750), () => setStage(STAGE.steps + i))
    return () => timers.forEach(clearTimeout)
  }, [active, record, steps.length])

  const on = (min: number) => (stage >= min ? styles.on : '')
  const correct = record.is_correct

  return (
    <div className={styles.window}>
      <div className={styles.bar}>
        <span className="mono">/tutor</span>
        <span className={`${styles.pill} mono`}>
          {t.common.subjects[record.subject]} · {record.language.toUpperCase()}
        </span>
      </div>

      <div className={styles.body}>
        <div className={styles.task}>
          <span className={`${styles.label} mono`}>{t.scenarios.task}</span>
          <p>{record.task}</p>
        </div>

        <div className={styles.answerRow}>
          <div className={`${styles.student} ${on(STAGE.typing)}`}>
            <span className={`${styles.label} mono`}>{t.scenarios.student}</span>
            <b className="mono">
              {record.student_answer.slice(0, typed)}
              {stage === STAGE.typing && <i className={styles.caret} />}
            </b>
          </div>
          <span className={`${styles.send} ${stage === STAGE.click ? styles.press : ''} ${on(STAGE.typing)}`}>{t.tutor.submit}</span>
          <span className={`${styles.cursor} ${stage >= STAGE.click ? styles.cursorAt : ''} ${on(STAGE.typing)}`} aria-hidden>
            <svg viewBox="0 0 16 20" width="16" height="20">
              <path d="M1 1 L1 16 L5 12 L8 19 L11 18 L8 11 L14 11 Z" />
            </svg>
          </span>
        </div>

        <div className={`${styles.thinking} ${stage === STAGE.thinking ? styles.on : ''}`} aria-hidden>
          <i />
          <i />
          <i />
        </div>

        <div className={`${styles.reply} ${on(STAGE.diagnosis)}`}>
          <div className={`${styles.diagnosis} ${correct ? styles.ok : ''}`}>
            <span className={`${styles.label} mono`}>
              {correct && <FiCheck />}
              {correct ? t.scenarios.confirmed : t.scenarios.diagnosis}
            </span>
            <p>{record.ref.diagnosis}</p>
          </div>

          <ol className={styles.steps}>
            {steps.map((step, i) => (
              <li key={step} className={on(STAGE.steps + i)}>
                <span className={`${styles.node} mono`}>{i + 1}</span>
                <p>{step}</p>
              </li>
            ))}
          </ol>

          <div className={`${styles.check} ${on(last)}`}>
            <span className={`${styles.label} mono`}>{t.scenarios.check}</span>
            <p className="serif">{record.ref.check_question}</p>
          </div>
        </div>
      </div>

      <div className={`${styles.source} mono`}>
        {t.scenarios.source} · #{record.id}
      </div>
    </div>
  )
}

export default DemoWindow
