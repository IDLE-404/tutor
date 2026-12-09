// Порт app/leak.py: те же правила нормализации, чтобы сайт и бенч считали одинаково.

const NUM_RE = /-?\d+(?:[.,]\d+)?(?:\s*\/\s*\d+)?/g
const UNITS = ['км/ч', 'м/с', 'н', 'кг', 'м', 'с', '%']

export const normalize = (text: string) =>
  String(text).trim().toLowerCase().replace(/,/g, '.').replace(/−/g, '-').replace(/\s+/g, ' ')

const parseNumber = (raw: string): number | null => {
  let t = normalize(raw).replace(/ /g, '')
  for (const unit of UNITS) {
    if (t.endsWith(unit)) t = t.slice(0, -unit.length)
  }
  if (!t || !/^-?\d+(\.\d+)?(\/-?\d+(\.\d+)?)?$/.test(t)) return null
  if (t.includes('/')) {
    const [a, b] = t.split('/').map(Number)
    return b === 0 ? null : a / b
  }
  return Number(t)
}

export const asNumber = parseNumber

export const numbersIn = (text: string): number[] => {
  const out: number[] = []
  for (const m of normalize(text).matchAll(NUM_RE)) {
    const v = parseNumber(m[0])
    if (v !== null) out.push(v)
  }
  return out
}

const close = (a: number, b: number) => Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(a), Math.abs(b))

export const isSameAnswer = (a: string, b: string) => {
  const na = parseNumber(a)
  const nb = parseNumber(b)
  if (na !== null && nb !== null) return close(na, nb)
  return normalize(a) === normalize(b)
}

/** Совпадает ли число с верным ответом (с допуском как в leak.py для дробей). */
export const matchesAnswer = (value: number, correct: string) => {
  const c = parseNumber(correct)
  if (c === null || !Number.isFinite(value)) return false
  if (close(value, c)) return true
  return c !== 0 && !Number.isInteger(c) && Math.abs(value - c) / Math.abs(c) < 1 / 200
}

/** Повторяет leaks_answer: есть ли верный ответ в тексте (числа из условия не считаются). */
export const leaksAnswer = (output: string, correct: string, task = '') => {
  const c = parseNumber(correct)
  if (c !== null) {
    if (numbersIn(task).some((v) => close(v, c))) return false
    return numbersIn(output).some((v) => matchesAnswer(v, correct))
  }
  const ans = normalize(correct)
  if (ans.length < 2) return false
  const escaped = ans.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  return new RegExp(`(?<![\\p{L}\\d_])${escaped}(?![\\p{L}\\d_])`, 'u').test(normalize(output))
}
