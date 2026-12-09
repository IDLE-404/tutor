import abacus from '@/assets/img/card-abacus.webp'
import circuit from '@/assets/img/card-circuit.webp'
import compass from '@/assets/img/card-compass.webp'
import felt from '@/assets/img/card-felt.webp'
import flask from '@/assets/img/card-flask.webp'
import flask2 from '@/assets/img/card-flask2.webp'
import lens from '@/assets/img/card-lens.webp'
import pendulum from '@/assets/img/card-pendulum.webp'
import plane from '@/assets/img/card-plane.webp'
import prism from '@/assets/img/card-prism.webp'
import road from '@/assets/img/card-road.webp'
import road2 from '@/assets/img/card-road2.webp'
import steps from '@/assets/img/card-steps.webp'
import { examples } from '@/shared/tutor/examples'
import type { TaskLang } from '@/shared/tutor/types'

export const photos = [compass, lens, prism, road, flask, pendulum, steps, circuit, felt, plane, abacus, road2, flask2]

export type StoryCard =
  | { kind: 'photo'; src: string }
  | { kind: 'task'; text: string }
  | { kind: 'diag'; label: string; text: string }
  | { kind: 'step'; label: string; text: string }
  | { kind: 'question'; label: string; text: string }
  | { kind: 'json' }

const short = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s)

/** 36 карточек: две трети — фотографии из Flow, треть — кусочки настоящего разбора. */
const FORMULAS = ['f(x) = (2x + 4)⁴', '∫₀⁴ 9x³ dx', 'T = 2π·√(m/k)', '86B2₁₆ → ?₁₀', 'ω = n·Ar / M', 'for j in range(i, n)', 'L = v²·sin 2α / g', '−11 → 8 bit']

export const buildCards = (lang: TaskLang | 'en', labels: { diag: string; step: string; check: string }): StoryCard[] => {
  const ui: StoryCard[] = []
  if (lang === 'en') {
    // в данных только ru и kk, поэтому для английского интерфейса — формулы без текста
    FORMULAS.forEach((text) => ui.push({ kind: 'task', text }))
  }
  const pool = lang === 'en' ? [] : examples.filter((e) => e.language === lang && !e.is_correct)
  pool.slice(0, 4).forEach((e, i) => {
    ui.push({ kind: 'task', text: short(e.task.split('\n')[0], 64) })
    ui.push({ kind: 'diag', label: labels.diag, text: short(e.ref.diagnosis, 70) })
    if (i % 2 === 0) ui.push({ kind: 'step', label: `${labels.step} ${i + 1}`, text: short(e.ref.hint_steps[i % e.ref.hint_steps.length], 60) })
    else ui.push({ kind: 'question', label: labels.check, text: short(e.ref.check_question, 64) })
  })
  ui.push({ kind: 'json' })

  const cards: StoryCard[] = []
  let p = 0
  let u = 0
  for (let i = 0; i < 36; i++) {
    // каждая третья — интерфейсная, остальные — фото
    if (i % 3 === 1 && u < ui.length) cards.push(ui[u++])
    else cards.push({ kind: 'photo', src: photos[p++ % photos.length] })
  }
  return cards
}
