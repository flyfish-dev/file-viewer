import { SSF, utils } from 'styled-exceljs'

export const formulaError = Symbol('Excel error')
export const formulaBlank = Symbol('Excel blank')
// An Excel error is a false formatting predicate. An unprovable result is not:
// a higher rule may still own its fill/font, or Stop If True may apply.
export const formulaUnknown = Symbol('Undetermined formatting predicate')

type Value = string | number | boolean | typeof formulaError | typeof formulaBlank | typeof formulaUnknown
type Formula =
  | { kind: 'literal'; value: Value }
  | { kind: 'ref'; row: number; col: number; fixedRow: boolean; fixedCol: boolean }
  | { kind: 'unary'; operator: string; argument: Formula }
  | { kind: 'binary'; operator: string; left: Formula; right: Formula }
  | { kind: 'call'; name: string; args: Formula[] }

export interface FormulaSheet {
  date1904: boolean
  value(row: number, col: number): Value
  /** Date presence can be proven without proving its numeric precision. */
  knownNonBlank?(row: number, col: number): boolean
}

const precedence: Record<string, number> = {
  '=': 1, '<>': 1, '<': 1, '>': 1, '<=': 1, '>=': 1, '+': 2, '-': 2, '*': 3, '/': 3
}

/** Compile only the bounded, pure formula subset used by conditional cell fills. */
export function compileConditionalFormula(input: string): Formula | undefined {
  if (!input || input.length > 512) return
  const scan = /\s*(#REF!|"(?:[^"]|"")*"|\$?[A-Z]{1,3}\$?[1-9]\d{0,6}|\d+(?:\.\d+)?|[A-Z]+|>=|<=|<>|[=><+*\-/(),])/iy
  const tokens: string[] = []
  let cursor = 0
  while (cursor < input.length) {
    scan.lastIndex = cursor
    const match = scan.exec(input)
    if (!match || tokens.length >= 96) return
    tokens.push(match[1])
    cursor = scan.lastIndex
  }

  let index = 0
  function consume(token: string) {
    if (tokens[index] !== token) throw formulaError
    index++
  }
  function term(depth: number): Formula {
    if (depth > 16) throw formulaError
    const token = tokens[index++]
    if (token === '(') {
      const node = expression(0, depth + 1)
      consume(')')
      return node
    }
    if (token === '-' || token === '+')
      return { kind: 'unary', operator: token, argument: term(depth + 1) }
    if (token === '#REF!') return { kind: 'literal', value: formulaError }
    if (token?.startsWith('"'))
      return { kind: 'literal', value: token.slice(1, -1).replace(/""/g, '"') }
    if (/^\d/.test(token || '')) {
      const significant = token!.replace('.', '').replace(/^0+|0+$/g, '')
      return { kind: 'literal', value: significant.length > 15 ? formulaUnknown : stableNumber(Number(token)) }
    }
    const address = /^(\$?)([A-Z]{1,3})(\$?)([1-9]\d{0,6})$/i.exec(token || '')
    if (address) {
      const ref = utils.decode_cell(address[2].toUpperCase() + address[4])
      if (ref.r >= 1048576 || ref.c >= 16384) throw formulaError
      return { kind: 'ref', row: ref.r, col: ref.c, fixedRow: !!address[3], fixedCol: !!address[1] }
    }
    const name = token?.toUpperCase()
    if (!name || !['AND', 'OR', 'NOT', 'ISBLANK', 'INT', 'WEEKDAY', 'TRUE', 'FALSE'].includes(name))
      throw formulaError
    if ((name === 'TRUE' || name === 'FALSE') && tokens[index] !== '(')
      return { kind: 'literal', value: name === 'TRUE' }
    consume('(')
    const args: Formula[] = []
    if (tokens[index] !== ')') {
      args.push(expression(0, depth + 1))
      while (tokens[index] === ',') {
        index++
        args.push(expression(0, depth + 1))
      }
    }
    consume(')')
    return { kind: 'call', name, args }
  }
  function expression(priority: number, depth: number): Formula {
    let left = term(depth)
    while ((precedence[tokens[index]] || 0) > priority) {
      const operator = tokens[index++]
      left = { kind: 'binary', operator, left, right: expression(precedence[operator], depth + 1) }
    }
    return left
  }
  try {
    const node = expression(0, 0)
    return index === tokens.length ? node : undefined
  } catch {
    return undefined
  }
}

// Excel's stored/displayed number policy cannot be reconstructed using
// binary64 alone at precision boundaries. Prefer the native style there.
const stableNumber = (n: number): number | typeof formulaUnknown =>
  Number.isFinite(n) && Number(n.toPrecision(15)) === n ? n : formulaUnknown

function number(value: Value, budget: FormulaTextBudget): number | typeof formulaError | typeof formulaUnknown {
  if (value === formulaBlank) return 0
  if (value === formulaError || value === formulaUnknown) return value
  if (typeof value !== 'string') return stableNumber(Number(value))
  if (!consumeConditionalText(budget, value.length)) return formulaUnknown
  // Decimal ASCII text is unambiguous; dates, grouping and localized numbers are not.
  const literal = value.trim()
  if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(literal)) return formulaUnknown
  if (literal.split(/[eE]/)[0].replace(/[.+-]/g, '').replace(/^0+|0+$/g, '').length > 15) return formulaUnknown
  return stableNumber(Number(literal))
}

const rank = (value: string | number | boolean) =>
  typeof value === 'number' ? 0 : typeof value === 'string' ? 1 : 2

export interface FormulaTextBudget {
  remaining: number
}

/** Charge both comparisons and the restricted SEARCH implementation before inspecting text. */
export function consumeConditionalText(budget: FormulaTextBudget, length: number): boolean {
  if (budget.remaining < 0) return false
  budget.remaining -= length
  return budget.remaining >= 0
}

export function compareConditionalValues(operator: string, left: Value, right: Value, budget: FormulaTextBudget): Value {
  if (left === formulaUnknown || right === formulaUnknown) return formulaUnknown
  if (left === formulaError || right === formulaError) return formulaError
  if (left === formulaBlank) left = typeof right === 'string' ? '' : typeof right === 'boolean' ? false : 0
  if (right === formulaBlank) right = typeof left === 'string' ? '' : typeof left === 'boolean' ? false : 0
  if (typeof left !== typeof right) return compareConditionalValues(operator, rank(left), rank(right), budget)
  if (typeof left === 'string' && typeof right === 'string') {
    // Length is constant-time even for large strings. Refuse before case
    // folding or comparing, and retain a sticky exhaustion flag for callers.
    if (!consumeConditionalText(budget, left.length + right.length)) return formulaError
    // The reporter compared these equivalences against desktop Excel. Other
    // localized ordering and non-equivalent Unicode spellings stay undecided.
    const before = left === right
    const fold = (s: string) => s.normalize('NFC').replace(/\u00ad/g, '').replace(/[œŒ]/g, 'OE').toUpperCase()
    const plain = /^[A-Za-z0-9 ]*$/.test(left) && /^[A-Za-z0-9 ]*$/.test(right)
    left = fold(left)
    right = fold(right)
    if (!before && left !== right && (!plain || !['=', '<>'].includes(operator))) return formulaUnknown
  }
  if (typeof left === 'number' && typeof right === 'number' &&
    (stableNumber(left) === formulaUnknown || stableNumber(right) === formulaUnknown)) return formulaUnknown
  switch (operator) {
    case '=': return left === right
    case '<>': return left !== right
    case '<': return left < right
    case '>': return left > right
    case '<=': return left <= right
    case '>=': return left >= right
    default: return formulaError
  }
}

/** AND/OR distinguish a cell reference from a scalar, even after both produce text. */
function evaluateLogical(name: 'AND' | 'OR', args: Formula[], evaluate: (arg: Formula) => Value): Value {
  const all = name === 'AND'
  let result = all
  let hasValue = false
  for (const arg of args) {
    const value = evaluate(arg)
    if (value === formulaUnknown || value === formulaError) return value
    if (arg.kind === 'ref' && (value === formulaBlank || typeof value === 'string')) continue

    let logical: boolean
    if (typeof value === 'string') {
      // Only scalar TRUE/FALSE text participates; quoted numbers are not numbers.
      if (value.length !== 4 && value.length !== 5) continue
      const text = value.toUpperCase()
      if (text !== 'TRUE' && text !== 'FALSE') continue
      logical = text === 'TRUE'
    } else {
      logical = value !== formulaBlank && Boolean(value)
    }
    hasValue = true
    // Visit the remaining arguments: a later error takes precedence over TRUE/FALSE.
    result = all ? result && logical : result || logical
  }
  return hasValue ? result : formulaError
}

function evaluateFunction(name: string, args: Value[], date1904: boolean, budget: FormulaTextBudget): Value {
  if (args.includes(formulaUnknown)) return formulaUnknown
  if (name === 'ISBLANK') return args.length === 1 ? args[0] === formulaBlank : formulaError
  if (args.includes(formulaError)) return formulaError
  if (name === 'TRUE' || name === 'FALSE') return !args.length ? name === 'TRUE' : formulaError
  const first = number(args[0], budget)
  if (typeof first !== 'number') return first
  if (name === 'NOT') return args.length === 1 ? !first : formulaError
  if (name === 'INT') return args.length === 1 ? Math.floor(first) : formulaError
  const weekdayMode = args.length === 1 ? 1 : number(args[1], budget)
  if (weekdayMode === formulaUnknown) return formulaUnknown
  if (name === 'WEEKDAY' && typeof weekdayMode === 'number' && Number.isInteger(weekdayMode)
    && (args.length === 1 || args.length === 2) && ([1, 2, 3].includes(weekdayMode) || (weekdayMode >= 11 && weekdayMode <= 17))) {
    // At a rollover where the real serial and SSF's date rounding disagree,
    // neither weekday is proven. Native Excel's exact subsecond threshold
    // is not specified here, so preserve the authored format in that case.
    const date = SSF.parse_date_code(first, { date1904 })
    if (!date) return formulaError
    if (date.D !== Math.floor(first)) return formulaUnknown
    // Modes 11–17 number the week from 1, starting Monday through Sunday.
    if (weekdayMode >= 11) return (date.q + 7 - (weekdayMode - 10) % 7) % 7 + 1
    return weekdayMode === 1 ? date.q + 1 : (date.q + 6) % 7 + (weekdayMode === 2 ? 1 : 0)
  }
  return formulaError
}

export function evaluateConditionalFormula(
  formula: Formula, sheet: FormulaSheet, origin: { r: number; c: number }, row: number, col: number, budget: FormulaTextBudget
): Value {
  if (budget.remaining < 0) return formulaError
  const evaluate = (node: Formula) => evaluateConditionalFormula(node, sheet, origin, row, col, budget)
  const reference = (node: Extract<Formula, { kind: 'ref' }>) => {
    // Relative references wrap over worksheet edges from the range union
    // anchor, including direct existence checks.
    const r = node.row + (node.fixedRow ? 0 : row - origin.r)
    const c = node.col + (node.fixedCol ? 0 : col - origin.c)
    return { row: (r + 1048576) % 1048576, col: (c + 16384) % 16384 }
  }
  switch (formula.kind) {
    case 'literal': return formula.value
    case 'ref': {
      // Relative CF references wrap over worksheet edges. The range union's
      // anchor still comes from the applicable worksheet, not the viewport.
      const position = reference(formula)
      return sheet.value(position.row, position.col)
    }
    case 'unary': {
      const value = number(evaluate(formula.argument), budget)
      return typeof value !== 'number' ? value : formula.operator === '-' ? -value : value
    }
    case 'call':
      if (formula.name === 'ISBLANK' && formula.args.length === 1 && formula.args[0].kind === 'ref') {
        const position = reference(formula.args[0])
        if (sheet.knownNonBlank?.(position.row, position.col)) return false
      }
      if (formula.name === 'AND' || formula.name === 'OR')
        return evaluateLogical(formula.name, formula.args, evaluate)
      return evaluateFunction(formula.name, formula.args.map(evaluate), sheet.date1904, budget)
    case 'binary': {
      const left = evaluate(formula.left), right = evaluate(formula.right)
      const op = formula.operator
      if (!['+', '-', '*', '/'].includes(op)) return compareConditionalValues(op, left, right, budget)
      const x = number(left, budget), y = number(right, budget)
      if (x === formulaUnknown || y === formulaUnknown) return formulaUnknown
      if (x === formulaError || y === formulaError || (op === '/' && !y)) return formulaError
      const result = op === '+' ? x + y : op === '-' ? x - y : op === '*' ? x * y : x / y
      // Cancellation across 15-significant-digit boundaries depends on Excel's
      // operation and stored precision. A tiny residual is not proof of truth.
      if ((op === '+' || op === '-') && result !== 0 &&
          Math.abs(result) <= Math.max(Math.abs(x), Math.abs(y)) * 1e-14) return formulaUnknown
      return Number.isFinite(result) ? stableNumber(result) : formulaError
    }
  }
}
