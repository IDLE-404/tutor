import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react'
import { FiArrowUp, FiChevronDown, FiLock } from 'react-icons/fi'
import { useI18n } from '@/shared/i18n/I18nContext'
import { detectLang } from '@/shared/tutor/api'
import type { Subject, TaskLang } from '@/shared/tutor/types'
import styles from './Composer.module.css'

export type Draft = {
  task: string
  student: string
  correct: string
  subject: Subject
  subjectTouched: boolean
  language: TaskLang | 'auto'
}

type Props = {
  draft: Draft
  setDraft: (d: Draft) => void
  onSubmit: () => void
  busy: boolean
}

const SUBJECTS: Subject[] = ['math', 'physics', 'chemistry', 'informatics']

/** Одно поле как в ChatGPT: условие сверху, ответы и настройки — чипами снизу. */
const Composer = ({ draft, setDraft, onSubmit, busy }: Props) => {
  const { t } = useI18n()
  const taskRef = useRef<HTMLTextAreaElement>(null)
  const [menu, setMenu] = useState(false)
  const ready = draft.task.trim() && draft.student.trim() && draft.correct.trim() && !busy
  const lang = draft.language === 'auto' ? detectLang(draft.task) : draft.language

  // textarea растёт вместе с текстом
  useEffect(() => {
    const el = taskRef.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${Math.min(el.scrollHeight, 200)}px`
  }, [draft.task])

  const submit = (e?: FormEvent) => {
    e?.preventDefault()
    if (ready) onSubmit()
  }

  const onKey = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      submit()
    }
  }

  const set = (patch: Partial<Draft>) => setDraft({ ...draft, ...patch })
  const nextLang = () => set({ language: draft.language === 'auto' ? (lang === 'ru' ? 'kk' : 'ru') : draft.language === 'ru' ? 'kk' : 'auto' })

  return (
    <form className={styles.composer} onSubmit={submit}>
      <textarea
        ref={taskRef}
        rows={1}
        value={draft.task}
        placeholder={t.tutor.taskPh}
        aria-label={t.tutor.taskLabel}
        onChange={(e) => set({ task: e.target.value })}
        onKeyDown={onKey}
      />

      <div className={styles.row}>
        <label className={styles.chipInput}>
          <span>{t.tutor.studentLabel}</span>
          <input value={draft.student} placeholder={t.tutor.studentLabel} onChange={(e) => set({ student: e.target.value })} autoComplete="off" size={6} />
        </label>
        <label className={`${styles.chipInput} ${styles.secret}`} title={t.tutor.correctHint}>
          <FiLock />
          <span>{t.tutor.correctLabel}</span>
          <input value={draft.correct} placeholder={t.tutor.correctLabel} onChange={(e) => set({ correct: e.target.value })} autoComplete="off" size={6} />
        </label>

        <div className={styles.menuWrap}>
          <button type="button" className={styles.chip} onClick={() => setMenu((v) => !v)} aria-expanded={menu} aria-label={t.tutor.subject}>
            {t.common.subjects[draft.subject]} <FiChevronDown />
          </button>
          {menu && (
            <div className={styles.menu} role="menu" onMouseLeave={() => setMenu(false)}>
              {SUBJECTS.map((s) => (
                <button
                  key={s}
                  type="button"
                  role="menuitemradio"
                  aria-checked={draft.subject === s}
                  className={draft.subject === s ? styles.menuOn : ''}
                  onClick={() => {
                    set({ subject: s, subjectTouched: true })
                    setMenu(false)
                  }}
                >
                  {t.common.subjects[s]}
                </button>
              ))}
            </div>
          )}
        </div>

        <button type="button" className={`${styles.chip} mono`} onClick={nextLang} aria-label={t.tutor.language}>
          {lang.toUpperCase()}
          {draft.language === 'auto' && <small>{t.tutor.auto}</small>}
        </button>

        <button type="submit" className={styles.send} disabled={!ready} aria-label={t.tutor.submit}>
          <FiArrowUp />
        </button>
      </div>
    </form>
  )
}

export default Composer
