import type { TaskLang, TutorAnswer, TutorRequest } from './types'

// Сайт ходит в бэкенд демо (web/backend/server.py), а тот — в POST /tutor сервиса репетитора.
// В dev и preview Vite проксирует /api на :8100 (см. vite.config.ts); другой адрес — VITE_ZHOL_API.
const BASE = ((import.meta.env.VITE_ZHOL_API as string | undefined) || '').replace(/\/$/, '')

export type ErrorKind = 'offline' | 'timeout' | 'empty' | 'http' | 'backend'

export class ApiError extends Error {
  kind: ErrorKind
  constructor(kind: ErrorKind, message: string) {
    super(message)
    this.kind = kind
  }
}

export type ChatSummary = {
  id: string
  title: string
  subject: TutorRequest['subject']
  language: TaskLang
  updated_at: number
  solved: boolean
}

export type UserMessage = { id: number; role: 'user'; student_answer: string; retry: boolean }

export type TutorMessage = {
  id: number
  role: 'tutor'
  student_answer: string
  student_correct: boolean
  verdict: 'right' | 'wrong' | null
  status: 'done' | 'error'
  answer?: TutorAnswer
  ms?: number
  error?: Exclude<ErrorKind, 'backend'>
}

export type Chat = Omit<ChatSummary, 'updated_at'> & {
  task: string
  correct_answer: string
  messages: (UserMessage | TutorMessage)[]
}

export type Health = { backend: boolean; tutor: boolean }

const call = async <T>(path: string, init?: RequestInit, timeoutMs = 60_000): Promise<T> => {
  let res: Response
  try {
    res = await fetch(`${BASE}/api${path}`, {
      ...init,
      headers: init?.body ? { 'Content-Type': 'application/json' } : undefined,
      signal: init?.signal ? AbortSignal.any([init.signal, AbortSignal.timeout(timeoutMs)]) : AbortSignal.timeout(timeoutMs),
    })
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') throw error
    throw new ApiError(error instanceof DOMException && error.name === 'TimeoutError' ? 'timeout' : 'backend', String(error))
  }
  // 502/504 от прокси Vite — бэкенд не запущен
  if (res.status === 502 || res.status === 504) throw new ApiError('backend', `HTTP ${res.status}`)
  if (!res.ok) throw new ApiError('http', `HTTP ${res.status}`)
  return (await res.json()) as T
}

export const getHealth = async (): Promise<Health> => {
  try {
    const data = await call<{ ok: boolean; tutor: boolean }>('/health', undefined, 6000)
    return { backend: !!data.ok, tutor: !!data.tutor }
  } catch {
    return { backend: false, tutor: false }
  }
}

export const listChats = () => call<ChatSummary[]>('/chats')
export const getChat = (id: string, signal?: AbortSignal) => call<Chat>(`/chats/${id}`, { signal })
export const createChat = (req: TutorRequest, signal?: AbortSignal) =>
  call<Chat>('/chats', { method: 'POST', body: JSON.stringify(req), signal })
export const sendAnswer = (id: string, student_answer: string, signal?: AbortSignal) =>
  call<Chat>(`/chats/${id}/answers`, { method: 'POST', body: JSON.stringify({ student_answer }), signal })
export const retryLast = (id: string, signal?: AbortSignal) =>
  call<Chat>(`/chats/${id}/retry`, { method: 'POST', body: '{}', signal })
export const deleteChat = (id: string) => call<{ ok: boolean }>(`/chats/${id}`, { method: 'DELETE' })

const KK_LETTERS = /[әғқңөұүһіӘҒҚҢӨҰҮҺІ]/

export const detectLang = (text: string): TaskLang => (KK_LETTERS.test(text) ? 'kk' : 'ru')
