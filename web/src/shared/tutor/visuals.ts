// Визуализации строит код по условию задачи, а не модель.
// Правило: ни одна визуализация не показывает верный ответ. Всё, что выводится числом,
// проходит через guard; если ответ всё-таки проскакивает, визуализация не показывается.

import { asNumber, matchesAnswer, numbersIn } from './answer'
import { tryCompile, type Compiled } from './expr'
import type { Subject, TaskLang } from './types'

export type GivenItem = { sym: string; value: string; unit: string }

export type Visual =
  | { kind: 'given'; items: GivenItem[]; find: string | null }
  | {
      kind: 'plot'
      label: string
      fn: Compiled
      domain: [number, number]
      shade: [number, number] | null
      point: number | null
      /** верный ответ числом, если он числовой: график не должен его показывать */
      answer: number | null
      hide: (y: number) => boolean
    }
  | { kind: 'loop'; demoN: number; taskN: number; rows: number[]; outerVar: string; innerVar: string }
  | { kind: 'digits'; digits: string[]; base: number }
  | { kind: 'bits'; width: number }
  | { kind: 'array'; values: number[] }

type Input = { subject: Subject; language: TaskLang; task: string; correct_answer: string }

// ---------------------------------------------------------------- «Дано»

const UNIT_SYMBOLS: [RegExp, string][] = [
  [/^Н\/м$/, 'k'],
  [/^м\/с²$/, 'g'],
  [/^(м\/с|км\/ч)$/, 'v'],
  [/^(кг|г)$/, 'm'],
  [/^°$/, 'α'],
  [/^(Ом|кОм|МОм)$/, 'R'],
  [/^(мкФ|нФ|Ф)$/, 'C'],
  [/^(В|кВ)$/, 'U'],
  [/^(А|мА)$/, 'I'],
  [/^(Дж|кДж|кДж\/моль|эВ)$/, 'E'],
  [/^К$/, 'T'],
  [/^(л|мл|м³)$/, 'V'],
  [/^моль$/, 'n'],
  [/^г\/моль$/, 'M'],
  [/^(Па|кПа|атм)$/, 'p'],
  [/^(Гц|кГц)$/, 'ν'],
  [/^(с|мин|ч)$/, 't'],
  [/^(м|см|км)$/, 's'],
  [/^(нм)$/, 'λ'],
  [/^%$/, 'w'],
]

const UNIT_RE =
  /(?<![\w,.])(-?\d+(?:[.,]\d+)?)\s*(кДж\/моль|г\/моль|моль\/л|м\/с²|Н\/м|м\/с|км\/ч|кОм|МОм|мкФ|нФ|кДж|кПа|кГц|мин|Ом|Дж|эВ|Па|атм|Гц|Ф|кВ|В|мА|А|кг|г|°|К|мл|м³|л|моль|нм|см|км|м|с|ч|%)(?![\p{L}])/gu

const FIND_WORDS: [RegExp, string][] = [
  [/период|периодын/i, 'T'],
  [/дальност|қашықтығ/i, 'L'],
  [/массов\w* дол|массалық үлес/i, 'ω'],
  [/напряжени|кернеу/i, 'U'],
  [/объ[её]м|көлем/i, 'V'],
  [/\bpH\b/, 'pH'],
  [/скорост|жылдамдығ/i, 'v'],
  [/давлени|қысым/i, 'p'],
  [/сопротивлени|кедергі/i, 'R'],
  [/энерги|энергия/i, 'E'],
  [/температур/i, 'T'],
  [/масс[ау]\b|массасын/i, 'm'],
  [/КПД|ПӘК/i, 'η'],
  [/фокусн|фокус/i, 'f'],
  [/ток\b|ток күш/i, 'I'],
  [/высот|биіктіг/i, 'h'],
  [/время|уақыт/i, 't'],
  [/количеств\w* веществ|зат мөлшер/i, 'n'],
]

const given = (task: string): Visual | null => {
  const items: GivenItem[] = []
  const used = new Map<string, number>()
  for (const m of task.matchAll(UNIT_RE)) {
    const unit = m[2]
    // явное обозначение перед числом: "g = 10 м/с²"
    const before = task.slice(Math.max(0, (m.index ?? 0) - 6), m.index).match(/([A-Za-zα-ωΑ-Ω])\s*=\s*$/)
    let sym = before?.[1] ?? UNIT_SYMBOLS.find(([re]) => re.test(unit))?.[1] ?? '·'
    const n = (used.get(sym) ?? 0) + 1
    used.set(sym, n)
    if (n > 1) sym = `${sym}${String(n).replace(/\d/g, (d) => '₀₁₂₃₄₅₆₇₈₉'[+d])}`
    items.push({ sym, value: m[1].replace('.', ','), unit })
  }
  if (items.length < 2) return null
  // "Ответ округлите до сотых, в секундах" — это не данные
  const find = FIND_WORDS.find(([re]) => re.test(task))?.[1] ?? null
  return { kind: 'given', items, find }
}

// ---------------------------------------------------------------- график

const SUB_DIGITS = '₀₁₂₃₄₅₆₇₈₉'
const fromSub = (s: string) => s.replace(/[₀-₉]/g, (c) => String(SUB_DIGITS.indexOf(c)))

const cleanExpr = (raw: string) => {
  // берём хвост до первой кириллицы / знака конца фразы
  const cut = raw.split(/[\p{Script=Cyrillic}]|[;:?!]|\.\s|\.$|,\s/u)[0]
  return cut.trim().replace(/[.,]$/, '').trim()
}

const plot = (task: string, correct: string): Visual | null => {
  if (/уравнен|теңдеу|неравенств|теңсіздік/i.test(task)) return null
  const hide = (y: number) => matchesAnswer(y, correct) || matchesAnswer(Math.round(y * 100) / 100, correct)
  const answer = asNumber(correct)

  const integral = /∫\s*([₀-₉\-−\d]+)?\s*\^?\s*([−\-]?\d+)\s*(.+?)\s*d([xt])/u.exec(task)
  if (integral) {
    const a = Number(fromSub(integral[1] ?? '0').replace('−', '-'))
    const b = Number(integral[2].replace('−', '-'))
    const fn = tryCompile(integral[3])
    if (fn && Number.isFinite(a) && Number.isFinite(b) && b > a) {
      const pad = (b - a) * 0.35
      return { kind: 'plot', label: `y = ${integral[3].trim()}`, fn: (e) => fn({ x: e.x }), domain: [a - pad, b + pad], shade: [a, b], point: null, answer, hide }
    }
  }

  const def = /f\s*\(\s*x\s*\)\s*=\s*([^\n]+)/.exec(task)
  if (!def) return null
  const src = cleanExpr(def[1])
  const fn = tryCompile(src)
  if (!fn) return null
  const at = /f\s*[′'’]+\s*\(\s*([−\-]?\d+(?:[.,]\d+)?)\s*\)/.exec(task)
  const x0 = at ? Number(at[1].replace('−', '-').replace(',', '.')) : null
  const c = x0 ?? 0
  return { kind: 'plot', label: `f(x) = ${src}`, fn, domain: [c - 3, c + 3], shade: null, point: x0, answer, hide }
}

// ---------------------------------------------------------------- трассировка цикла

type Line = { indent: number; text: string }

const runLoops = (lines: Line[], env: Record<string, number>, counter: string, budget: { left: number }): boolean => {
  for (let k = 0; k < lines.length; k++) {
    const { indent, text } = lines[k]
    const forM = /^for\s+(\w+)\s+in\s+range\((.+)\)\s*:$/.exec(text)
    if (forM) {
      const body: Line[] = []
      while (k + 1 < lines.length && lines[k + 1].indent > indent) body.push(lines[++k])
      const args = forM[2].split(',').map((a) => tryCompile(a.trim()))
      if (args.some((a) => !a) || args.length > 3) return false
      const vals = args.map((a) => Math.trunc((a as Compiled)(env)))
      const [start, stop, step] = vals.length === 1 ? [0, vals[0], 1] : [vals[0], vals[1], vals[2] ?? 1]
      if (!step) return false
      for (let v = start; step > 0 ? v < stop : v > stop; v += step) {
        if (--budget.left < 0) return false
        env[forM[1]] = v
        if (!runLoops(body, env, counter, budget)) return false
      }
      continue
    }
    const aug = /^(\w+)\s*([+\-*])=\s*(.+)$/.exec(text)
    const set = /^(\w+)\s*=\s*(.+)$/.exec(text)
    const m = aug ?? set
    if (!m) return false
    const fn = tryCompile(aug ? aug[3] : (set as RegExpExecArray)[2])
    if (!fn) return false
    const value = fn(env)
    if (aug) {
      const cur = env[aug[1]] ?? 0
      env[aug[1]] = aug[2] === '+' ? cur + value : aug[2] === '-' ? cur - value : cur * value
    } else env[m[1]] = value
    if (!Number.isFinite(env[m[1]])) return false
  }
  return true
}

const loop = (task: string, correct: string): Visual | null => {
  if (!/for\s+\w+\s+in\s+range/.test(task)) return null
  const nM = /\bn\s*=\s*(\d+)/.exec(task)
  if (!nM) return null
  const taskN = Number(nM[1])
  const code = task.slice(task.search(/\n\s*\w+\s*=|\nfor\s/)).split('\n').filter((l) => l.trim())
  const lines = code.map((l) => ({ indent: l.length - l.trimStart().length, text: l.trim() }))
  const outer = lines.findIndex((l) => l.text.startsWith('for '))
  if (outer < 0) return null
  const outerM = /^for\s+(\w+)\s+in\s+range\((.+)\)\s*:$/.exec(lines[outer].text)
  const counter = /(\w+)\s*\+=/.exec(task)?.[1]
  if (!outerM || !counter) return null
  const innerVar = /for\s+(\w+)/g
  const vars = [...task.matchAll(innerVar)].map((m) => m[1])

  // прогоняем внешний цикл по одной итерации и записываем, сколько раз сработал счётчик
  const run = (n: number) => {
    const env: Record<string, number> = { n }
    // строку вида "n = 200" из самой программы пропускаем, иначе n вернётся к значению из задачи
    for (const l of lines.slice(0, outer)) if (!/^n\s*=/.test(l.text)) runLoops([l], env, counter, { left: 10_000 })
    const argFns = outerM[2].split(',').map((a) => tryCompile(a.trim()))
    if (argFns.some((a) => !a)) return null
    const vals = argFns.map((a) => Math.trunc((a as Compiled)(env)))
    const [start, stop, step] = vals.length === 1 ? [0, vals[0], 1] : [vals[0], vals[1], vals[2] ?? 1]
    const body: Line[] = []
    for (let k = outer + 1; k < lines.length && lines[k].indent > lines[outer].indent; k++) body.push(lines[k])
    const rows: number[] = []
    for (let v = start; step > 0 ? v < stop : v > stop; v += step) {
      env[outerM[1]] = v
      const before = env[counter] ?? 0
      if (!runLoops(body, env, counter, { left: 10_000 })) return null
      rows.push((env[counter] ?? 0) - before)
      if (rows.length > 12 || rows[rows.length - 1] > 24) return null
    }
    return rows
  }

  const demoN = [4, 5, 3].find((n) => n !== taskN) ?? 4
  const rows = run(demoN)
  if (!rows || !rows.length) return null
  // если число итераций не зависит от n (границы — константы), трассировка и есть сама задача
  const other = run(demoN + 1)
  if (!other || other.join() === rows.join()) return null
  // сумму не выводим, но и посчитанные клетки не должны давать ответ
  const total = rows.reduce((a, b) => a + b, 0)
  if ([demoN, total, ...rows].some((v) => matchesAnswer(v, correct))) return null
  return { kind: 'loop', demoN, taskN, rows, outerVar: outerM[1], innerVar: vars[1] ?? 'j' }
}

// ---------------------------------------------------------------- разряды

const BASES: Record<string, number> = { '₂': 2, '₈': 8, '₁₆': 16 }

const digits = (task: string): Visual | null => {
  const m = /([0-9A-Fa-f]+)(₁₆|₈|₂)/.exec(task)
  if (m) {
    const base = BASES[m[2]]
    const ds = m[1].toUpperCase().split('')
    if (ds.length > 10 || ds.some((d) => parseInt(d, 16) >= base)) return null
    return { kind: 'digits', digits: ds, base }
  }
  const bits = /(\d+)[\s-]*(?:битн|бит|биттік)/i.exec(task)
  if (bits && /дополнительн|қосымша|прям|обратн|двоичн|екілік/i.test(task)) {
    const width = Number(bits[1])
    if (width >= 4 && width <= 16) return { kind: 'bits', width }
  }
  return null
}

// ---------------------------------------------------------------- массив

const array = (task: string): Visual | null => {
  const m = /\[([\d\s,−-]+)\]/.exec(task)
  if (!m) return null
  const values = m[1].split(',').map((s) => Number(s.trim().replace('−', '-')))
  if (values.length < 4 || values.length > 16 || values.some((v) => !Number.isFinite(v))) return null
  return { kind: 'array', values }
}

// ---------------------------------------------------------------- сборка и защита

const shownNumbers = (v: Visual): number[] => {
  switch (v.kind) {
    case 'given':
      return v.items.map((i) => Number(i.value.replace(',', '.')))
    case 'digits':
      return [...v.digits.map((_, k) => v.base ** (v.digits.length - 1 - k)), ...v.digits.map((d) => parseInt(d, 16))]
    case 'bits':
      return Array.from({ length: v.width }, (_, k) => 2 ** k)
    case 'array':
      return v.values
    case 'loop':
      return [v.demoN, ...v.rows]
    case 'plot':
      return [] // числа графика проверяются при отрисовке через hide()
  }
}

export const buildVisuals = (input: Input): Visual[] => {
  const { task, correct_answer: correct, subject } = input
  const taskNums = numbersIn(task)
  const candidates: (Visual | null)[] = []
  if (subject === 'physics' || subject === 'chemistry') candidates.push(given(task))
  if (subject === 'math' || subject === 'physics') candidates.push(plot(task, correct))
  if (subject === 'informatics') candidates.push(loop(task, correct), digits(task), array(task))
  return candidates.filter((v): v is Visual => {
    if (!v) return false
    // числа, которые и так есть в условии, утечкой не считаются (как в leak.py)
    return !shownNumbers(v).some((n) => matchesAnswer(n, correct) && !taskNums.some((t) => t === n))
  })
}
