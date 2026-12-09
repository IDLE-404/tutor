export type Subject = 'math' | 'physics' | 'chemistry' | 'informatics'
export type TaskLang = 'ru' | 'kk'

export type TutorRequest = {
  id?: string | number
  subject: Subject
  language: TaskLang
  task: string
  correct_answer: string
  student_answer: string
}

export type TutorAnswer = {
  diagnosis: string
  hint_steps: string[]
  check_question: string
}

export type Example = {
  id: number
  subject: Subject
  language: TaskLang
  topic: string
  task: string
  correct_answer: string
  student_answer: string
  is_correct: boolean
  ref: TutorAnswer
}
