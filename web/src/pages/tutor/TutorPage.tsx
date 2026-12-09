import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { FiLock, FiMenu } from 'react-icons/fi'
import { useI18n } from '@/shared/i18n/I18nContext'
import {
  ApiError,
  createChat,
  deleteChat,
  detectLang,
  getChat,
  getHealth,
  listChats,
  retryLast,
  sendAnswer,
  type Chat,
  type ChatSummary,
  type Health,
  type TutorMessage,
} from '@/shared/tutor/api'
import { SUBJECT_ICONS } from '@/shared/brand/subjectIcons'
import { THREAD_PATH } from '@/shared/brand/thread'
import { examples } from '@/shared/tutor/examples'
import { guessSubject } from '@/shared/tutor/guess'
import type { Example, TutorRequest } from '@/shared/tutor/types'
import { buildVisuals } from '@/shared/tutor/visuals'
import Composer, { type Draft } from './components/Composer/Composer'
import Reply, { Thinking } from './components/Reply/Reply'
import Sidebar from './components/Sidebar/Sidebar'
import type { ReferenceMessage } from './model'
import styles from './TutorPage.module.css'

const EMPTY: Draft = { task: '', student: '', correct: '', subject: 'math', subjectTouched: false, language: 'auto' }

/** Что сейчас в пути к бэкенду: новый разбор или повторная попытка в открытом. */
type Pending = { kind: 'create'; req: TutorRequest } | { kind: 'answer'; answer: string } | { kind: 'retry' }

const TutorPage = () => {
  const { t, lang } = useI18n()
  const [draft, setDraftState] = useState<Draft>(EMPTY)
  const [chats, setChats] = useState<ChatSummary[]>([])
  const [chat, setChat] = useState<Chat | null>(null)
  const [pending, setPending] = useState<Pending | null>(null)
  const [failure, setFailure] = useState<string | null>(null)
  const [references, setReferences] = useState<Record<number, ReferenceMessage>>({})
  const [health, setHealth] = useState<Health | null>(null)
  const [sideOpen, setSideOpen] = useState(false)
  const abortRef = useRef<AbortController | null>(null)
  const endRef = useRef<HTMLDivElement>(null)

  // предмет угадываем по условию, пока пользователь сам его не выбрал
  const setDraft = (d: Draft) => setDraftState(d.subjectTouched || d.task === draft.task ? d : { ...d, subject: guessSubject(d.task) })

  const refreshList = useCallback(async () => {
    try {
      setChats(await listChats())
    } catch {
      /* бэкенд лежит — статус внизу панели скажет об этом */
    }
  }, [])

  useEffect(() => {
    let alive = true
    const ping = async () => {
      const h = await getHealth()
      if (!alive) return
      setHealth(h)
      if (h.backend) refreshList()
    }
    ping()
    const id = window.setInterval(ping, 15_000)
    return () => {
      alive = false
      clearInterval(id)
    }
  }, [refreshList])

  // уходим со страницы — обрываем запрос: у llama-server один слот (-np 1)
  useEffect(() => () => abortRef.current?.abort(), [])

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' })
  }, [chat, pending])

  const visuals = useMemo(() => (chat ? buildVisuals(chat) : []), [chat])

  const run = async (kind: Pending, job: (signal: AbortSignal) => Promise<Chat>) => {
    abortRef.current?.abort()
    const ctrl = new AbortController()
    abortRef.current = ctrl
    setPending(kind)
    setFailure(null)
    try {
      const next = await job(ctrl.signal)
      setChat(next)
      refreshList()
      setHealth((h) => ({ backend: true, tutor: h?.tutor ?? true }))
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') return
      const kindOf = error instanceof ApiError ? error.kind : 'backend'
      if (kindOf === 'backend') setHealth({ backend: false, tutor: false })
      setFailure(t.tutor.errors[kindOf])
    } finally {
      if (abortRef.current === ctrl) setPending(null)
    }
  }

  const start = (req: TutorRequest) => {
    setChat(null)
    setReferences({})
    setDraftState(EMPTY)
    setSideOpen(false)
    run({ kind: 'create', req }, (signal) => createChat(req, signal))
  }

  const submitDraft = () =>
    start({
      subject: draft.subject,
      language: draft.language === 'auto' ? detectLang(draft.task) : draft.language,
      task: draft.task.trim(),
      correct_answer: draft.correct.trim(),
      student_answer: draft.student.trim(),
    })

  const pick = (e: Example) =>
    start({ subject: e.subject, language: e.language, task: e.task, correct_answer: e.correct_answer, student_answer: e.student_answer })

  const open = async (id: string) => {
    setSideOpen(false)
    if (pending) return
    try {
      setChat(await getChat(id))
      setReferences({})
      setFailure(null)
    } catch {
      setFailure(t.tutor.errors.backend)
    }
  }

  const remove = async (id: string) => {
    try {
      await deleteChat(id)
    } catch {
      return
    }
    if (chat?.id === id) setChat(null)
    refreshList()
  }

  const reset = () => {
    abortRef.current?.abort()
    setPending(null)
    setChat(null)
    setFailure(null)
    setDraftState(EMPTY)
    setSideOpen(false)
  }

  // эталон из train.csv можно показать только для записи из открытых данных и исходного ответа ученика
  const referenceFor = (m: TutorMessage) => {
    const ex = examples.find((e) => e.task === chat?.task && e.correct_answer === chat?.correct_answer)
    if (!ex || m.student_answer !== ex.student_answer) return null
    return () => setReferences((r) => ({ ...r, [m.id]: { ...m, status: 'done', answer: ex.ref, reference: true } }))
  }

  const busy = pending !== null
  const messages = chat?.messages ?? []
  const lastTutor = [...messages].reverse().find((m) => m.role === 'tutor')
  const suggestions = examples.filter((e) => e.language === (lang === 'kk' ? 'kk' : 'ru') && [74, 550, 16, 323, 133, 36, 140, 197].includes(e.id))
  const showEmpty = !chat && pending?.kind !== 'create'

  return (
    <div className={styles.page}>
      <Sidebar
        open={sideOpen}
        onClose={() => setSideOpen(false)}
        onNew={reset}
        onOpen={open}
        onDelete={remove}
        chats={chats}
        activeId={chat?.id ?? null}
        health={health}
      />

      <main className={styles.main}>
        <header className={styles.topbar}>
          <button className={styles.menu} onClick={() => setSideOpen(true)} aria-label={t.header.menu}>
            <FiMenu />
          </button>
          {chat && <span className={styles.title}>{chat.title}</span>}
        </header>

        {showEmpty ? (
          <div className={styles.empty}>
            <svg className={styles.mark} viewBox="0 0 600 120" role="img" aria-label={t.tutor.emptyTitle}>
              <path d={THREAD_PATH} pathLength={1} />
            </svg>
            <Composer draft={draft} setDraft={setDraft} onSubmit={submitDraft} busy={busy} />
            {failure && <p className={styles.failure}>{failure}</p>}
            <div className={styles.suggestions}>
              {suggestions.map((e, i) => (
                <button key={e.id} type="button" onClick={() => pick(e)} style={{ animationDelay: `${0.15 + i * 0.05}s` }}>
                  <img className={styles.icon} src={SUBJECT_ICONS[e.subject]} alt={t.common.subjects[e.subject]} />
                  <span className={styles.task}>{e.task.split('\n')[0]}</span>
                </button>
              ))}
            </div>
          </div>
        ) : (
          <>
            <div className={styles.scroll}>
              <div className={styles.thread} aria-live="polite">
                <div className={styles.user}>
                  <div className={styles.bubble}>
                    <p className={styles.userTask}>{chat?.task ?? (pending?.kind === 'create' ? pending.req.task : '')}</p>
                    <div className={styles.userMeta}>
                      <span>
                        {t.tutor.studentLabel}:{' '}
                        <b className="mono">
                          {chat ? (messages[0]?.role === 'user' ? messages[0].student_answer : '') : pending?.kind === 'create' ? pending.req.student_answer : ''}
                        </b>
                      </span>
                      <span className={styles.locked}>
                        <FiLock /> {t.tutor.correctHint}
                      </span>
                    </div>
                  </div>
                </div>

                {chat &&
                  messages.slice(1).map((m) =>
                    m.role === 'user' ? (
                      <div key={m.id} className={styles.user}>
                        <div className={`${styles.bubble} ${styles.small}`}>
                          <b className="mono">{m.student_answer}</b>
                        </div>
                      </div>
                    ) : (
                      <Reply
                        key={m.id + (references[m.id] ? '-ref' : '')}
                        message={references[m.id] ?? m}
                        task={chat.task}
                        correct={chat.correct_answer}
                        visuals={m.verdict === null ? visuals : []}
                        isLast={m.id === lastTutor?.id && !pending}
                        busy={busy}
                        onRetry={(answer) => run({ kind: 'answer', answer }, (signal) => sendAnswer(chat.id, answer, signal))}
                        onRepeat={() => run({ kind: 'retry' }, (signal) => retryLast(chat.id, signal))}
                        onShowReference={referenceFor(m)}
                      />
                    ),
                  )}

                {pending?.kind === 'answer' && (
                  <div className={styles.user}>
                    <div className={`${styles.bubble} ${styles.small}`}>
                      <b className="mono">{pending.answer}</b>
                    </div>
                  </div>
                )}
                {pending && <Thinking />}
                {failure && <p className={styles.failure}>{failure}</p>}
                <div ref={endRef} />
              </div>
            </div>
            <div className={styles.dock}>
              <p className={styles.disclaimer}>{t.tutor.disclaimer}</p>
            </div>
          </>
        )}
      </main>
    </div>
  )
}

export default TutorPage
