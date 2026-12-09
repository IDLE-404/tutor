import type { TutorMessage } from '@/shared/tutor/api'

/** Ответ из эталона train.csv: показывается только по кнопке, когда сервис недоступен. */
export type ReferenceMessage = Omit<TutorMessage, 'status'> & { status: 'done'; reference: true }
