// Маленький безопасный парсер выражений: без eval, только числа, переменные и пара функций.
// Понимает школьную запись: 2x, (2x + 4)^4, 9x³, 2·sin x, √(x), −5.

export type Env = Record<string, number>
export type Compiled = (env: Env) => number

type Tok = { t: 'num'; v: number } | { t: 'id'; v: string } | { t: 'op'; v: string }

const FUNCS: Record<string, (x: number) => number> = {
  sin: Math.sin,
  cos: Math.cos,
  tg: Math.tan,
  tan: Math.tan,
  ln: Math.log,
  lg: Math.log10,
  log: Math.log10,
  sqrt: Math.sqrt,
  '√': Math.sqrt,
  exp: Math.exp,
  abs: Math.abs,
}

const SUPER: Record<string, string> = { '²': '^2', '³': '^3', '⁴': '^4', '⁵': '^5' }

const tokenize = (src: string): Tok[] => {
  const s = src
    .replace(/[²³⁴⁵]/g, (c) => SUPER[c])
    .replace(/[−–]/g, '-')
    .replace(/[·×∙]/g, '*')
    .replace(/\*\*/g, '^')
    .replace(/(\d),(\d)/g, '$1.$2')
  const out: Tok[] = []
  let i = 0
  while (i < s.length) {
    const c = s[i]
    if (/\s/.test(c)) {
      i++
      continue
    }
    const num = /^\d+(\.\d+)?/.exec(s.slice(i))
    if (num) {
      out.push({ t: 'num', v: Number(num[0]) })
      i += num[0].length
      continue
    }
    if (c === '√' || c === 'π') {
      out.push(c === 'π' ? { t: 'num', v: Math.PI } : { t: 'id', v: '√' })
      i++
      continue
    }
    const id = /^[a-z_][a-z_0-9]*/i.exec(s.slice(i))
    if (id) {
      const word = id[0].toLowerCase()
      if (word in FUNCS || word === 'pi' || word.length === 1) {
        out.push(word === 'pi' ? { t: 'num', v: Math.PI } : { t: 'id', v: word })
        i += word.length
      } else {
        // склейка вроде "xy" или "ix": режем на однобуквенные переменные
        for (const ch of word) out.push({ t: 'id', v: ch })
        i += word.length
      }
      continue
    }
    if (s.startsWith('//', i)) {
      out.push({ t: 'op', v: '//' })
      i += 2
      continue
    }
    if ('+-*/^%()'.includes(c)) {
      out.push({ t: 'op', v: c })
      i++
      continue
    }
    throw new Error(`unexpected "${c}"`)
  }
  return out
}

const BIN: Record<string, [number, boolean]> = {
  '+': [1, false],
  '-': [1, false],
  '*': [2, false],
  '/': [2, false],
  '//': [2, false],
  '%': [2, false],
  '^': [4, true],
}

export const compile = (src: string): Compiled => {
  const toks = tokenize(src)
  let p = 0
  const peek = () => toks[p]
  const startsOperand = (t?: Tok) => !!t && (t.t === 'num' || t.t === 'id' || (t.t === 'op' && t.v === '('))

  const primary = (): Compiled => {
    const t = toks[p++]
    if (!t) throw new Error('unexpected end')
    if (t.t === 'num') return () => t.v
    if (t.t === 'op' && t.v === '(') {
      const inner = expr(0)
      if (peek()?.v !== ')') throw new Error('missing )')
      p++
      return inner
    }
    if (t.t === 'op' && (t.v === '-' || t.v === '+')) {
      const arg = expr(3)
      return t.v === '-' ? (e) => -arg(e) : arg
    }
    if (t.t === 'id') {
      const fn = FUNCS[t.v]
      if (fn) {
        const arg = peek()?.v === '(' ? primary() : expr(3)
        return (e) => fn(arg(e))
      }
      if (t.v === 'e') return () => Math.E
      return (e) => {
        const v = e[t.v]
        if (v === undefined) throw new Error(`unknown ${t.v}`)
        return v
      }
    }
    throw new Error(`unexpected ${t.v}`)
  }

  const expr = (minPrec: number): Compiled => {
    let left = primary()
    for (;;) {
      const t = peek()
      // неявное умножение: 2x, 2(x+1), )(
      if (startsOperand(t) && !(t?.t === 'op' && t.v !== '(')) {
        if (2 < minPrec) break
        const right = expr(3)
        const l = left
        left = (e) => l(e) * right(e)
        continue
      }
      if (!t || t.t !== 'op' || !(t.v in BIN)) break
      const [prec, rightAssoc] = BIN[t.v]
      if (prec < minPrec) break
      p++
      const right = expr(rightAssoc ? prec : prec + 1)
      const l = left
      const op = t.v
      left = (e) => {
        const a = l(e)
        const b = right(e)
        switch (op) {
          case '+':
            return a + b
          case '-':
            return a - b
          case '*':
            return a * b
          case '/':
            return a / b
          case '//':
            return Math.floor(a / b)
          case '%':
            return ((a % b) + b) % b
          default:
            return a ** b
        }
      }
    }
    return left
  }

  const fn = expr(0)
  if (p !== toks.length) throw new Error('trailing tokens')
  return fn
}

export const tryCompile = (src: string): Compiled | null => {
  try {
    return compile(src)
  } catch {
    return null
  }
}
