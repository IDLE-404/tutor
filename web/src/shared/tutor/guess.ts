import { asNumber, leaksAnswer, matchesAnswer, numbersIn } from './answer'
import type { Subject } from './types'

/** Грубая догадка о предмете по условию; пользователь всегда может поправить. */
export const guessSubject = (task: string): Subject => {
  const t = task.toLowerCase()
  if (/for\s+\w+\s+in|range\(|бит|байт|систем\w* счислен|санау жүйе|₁₆|₂\b|массив|алгоритм|python|рекурс|двоичн|екілік|маск\w* подсет|граф/.test(t))
    return 'informatics'
  if (/моль|г\/моль|раствор|ерітінді|реакц|кислот|қышқыл|ph\b|[A-Z][a-z]?[₂₃₄₅₆₇₈₉]/.test(task) || /массов\w* дол|массалық үлес/.test(t))
    return 'chemistry'
  if (/м\/с|н\/м|ом\b|кг|джоул|дж\b|скорост|жылдамд|маятник|конденсатор|линз|заряд|ток\b|напряжен|кернеу|g = 10/.test(t))
    return 'physics'
  return 'math'
}

/**
 * Последняя линия обороны на клиенте: если в тексте модели всё-таки оказался верный ответ,
 * закрываем это число. Сервис уже фильтрует утечки, так что срабатывать это не должно.
 */
export const maskLeak = (text: string, correct: string, task: string) => {
  if (!leaksAnswer(text, correct, task)) return text
  if (asNumber(correct) === null) {
    const escaped = correct.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    return text.replace(new RegExp(escaped, 'giu'), '•••')
  }
  const taskNums = numbersIn(task)
  return text.replace(/[-−]?\d+(?:[.,]\d+)?(?:\s*\/\s*\d+)?/g, (m) => {
    const [v] = numbersIn(m)
    if (v === undefined || taskNums.includes(v)) return m
    return matchesAnswer(v, correct) ? '•••' : m
  })
}
