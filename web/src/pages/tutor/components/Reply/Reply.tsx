import { useEffect, useRef, useState, type FormEvent } from 'react'
import { FiArrowUp, FiCheck, FiChevronDown, FiCopy, FiRotateCw } from 'react-icons/fi'
import { useI18n } from '@/shared/i18n/I18nContext'
import type { TutorMessage } from '@/shared/tutor/api'
import { maskLeak } from '@/shared/tutor/guess'
import type { Visual } from '@/shared/tutor/visuals'
import Visuals from '../Visuals/Visuals'
import type { ReferenceMessage } from '../../model'
import styles from './Reply.module.css'

type Props = {
  message: TutorMessage | ReferenceMessage
  task: string
  correct: string
  visuals: Visual[]
  isLast: boolean
  busy: boolean
  onRetry: (answer: string) => void
  onRepeat: () => void
  onShowReference: (() => void) | null
}

export const Thinking = () => {
  const { t } = useI18n()
  return (
    <div className={styles.thinking} role="status">
      <svg viewBox="0 0 120 20" aria-hidden>
        <path d="M2 10 C 20 0, 30 20, 50 10 S 80 0, 100 10 S 115 16, 118 10" pathLength={1} />
      </svg>
      <span>{t.tutor.thinking}</span>
    </div>
  )
}

const Reply = ({ message, task, correct, visuals, isLast, busy, onRetry, onRepeat, onShowReference }: Props) => {
  const { t } = useI18n()
  const [revealed, setRevealed] = useState(1)
  const [retry, setRetry] = useState('')
  const [copied, setCopied] = useState(false)
  const tailRef = useRef<HTMLDivElement>(null)

  // новый шаг и проверочный вопрос должны оказаться в кадре
  useEffect(() => {
    if (revealed > 1) tailRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' })
  }, [revealed])

  if (message.status === 'error') {
    return (
      <div className={styles.error}>
        <p>{t.tutor.errors[message.error ?? 'http']}</p>
        <div className={styles.errorActions}>
          <button type="button" onClick={onRepeat} disabled={busy}>
            <FiRotateCw /> {t.tutor.retry}
          </button>
          {onShowReference && (
            <button type="button" onClick={onShowReference}>
              {t.tutor.showRef}
            </button>
          )}
        </div>
      </div>
    )
  }

  const answer = message.answer!
  const clean = (s: string) => maskLeak(s, correct, task)
  const steps = answer.hint_steps
  const allShown = revealed >= steps.length
  const confirmed = message.verdict === 'right'
  const isReference = 'reference' in message

  const copy = async () => {
    const text = [clean(answer.diagnosis), ...steps.map((s, i) => `${i + 1}. ${clean(s)}`), clean(answer.check_question)].join('\n')
    try {
      await navigator.clipboard.writeText(text)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1600)
    } catch {
      /* без доступа к буферу просто ничего не делаем */
    }
  }

  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (!retry.trim() || busy) return
    onRetry(retry.trim())
    setRetry('')
  }

  return (
    <article className={styles.reply}>
      {isReference && <span className={`${styles.ref} mono`}>{t.tutor.reference}</span>}

      {message.verdict && (
        <p className={`${styles.verdict} ${confirmed ? styles.right : ''}`}>
          {confirmed && <FiCheck />} {confirmed ? t.tutor.right : t.tutor.wrong}
        </p>
      )}

      <div className={`${styles.diagnosis} ${message.student_correct ? styles.ok : ''}`}>
        <span className="mono">{message.student_correct ? t.tutor.confirmed : t.tutor.diagnosis}</span>
        <p>{clean(answer.diagnosis)}</p>
      </div>

      {visuals.length > 0 && <Visuals items={visuals} />}

      {steps.length > 0 && (
        <ol className={styles.steps}>
          {steps.slice(0, revealed).map((step, i) => (
            <li key={i}>
              <span className={`${styles.node} mono`}>{i + 1}</span>
              <p>{clean(step)}</p>
            </li>
          ))}
        </ol>
      )}

      {!allShown && (
        <div className={styles.stepActions}>
          <button type="button" className={styles.next} onClick={() => setRevealed((r) => r + 1)}>
            {t.tutor.nextStep} <FiChevronDown />
          </button>
          <button type="button" className={styles.rest} onClick={() => setRevealed(steps.length)}>
            {t.tutor.allSteps}
          </button>
          <span className={`${styles.counter} mono`}>
            {revealed} / {steps.length}
          </span>
        </div>
      )}

      {allShown && answer.check_question && (
        <div className={styles.check}>
          <span className="mono">{t.tutor.check}</span>
          <p className="serif">{clean(answer.check_question)}</p>
        </div>
      )}

      {allShown && (
        <div className={styles.actions}>
          <button type="button" onClick={copy} aria-label={t.tutor.copy} title={t.tutor.copy}>
            {copied ? <FiCheck /> : <FiCopy />}
          </button>
          {copied && <span className={styles.copied}>{t.tutor.copied}</span>}
        </div>
      )}

      {allShown && isLast && !message.student_correct && !isReference && (
        <form className={styles.retry} onSubmit={submit}>
          <input
            aria-label={t.tutor.retryTitle}
            value={retry}
            onChange={(e) => setRetry(e.target.value)}
            placeholder={t.tutor.retryPh}
            autoComplete="off"
          />
          <button type="submit" aria-label={t.tutor.send} disabled={!retry.trim() || busy}>
            <FiArrowUp />
          </button>
        </form>
      )}
      <div ref={tailRef} className={styles.tail} aria-hidden />
    </article>
  )
}

export default Reply
