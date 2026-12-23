import { SSF, utils } from 'styled-exceljs'

export const formulaError = Symbol('Excel error')
export const formulaBlank = Symbol('Excel blank')

type Value = string | number | boolean | typeof formulaError | typeof formulaBlank
type Formula =
  | { kind: 'literal'; value: Value }
  | { kind: 'ref'; row: number; col: number; fixedRow: boolean; fixedCol: boolean }
  | { kind: 'unary'; operator: string; argument: Formula }
  | { kind: 'binary'; operator: string; left: Formula; right: Formula }
  | { kind: 'call'; name: string; args: Formula[] }

export interface FormulaSheet {
  date1904: boolean
  value(row: number, col: number): Value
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
    if (/^\d/.test(token || '')) return { kind: 'literal', value: Number(token) }
    const address = /^(\$?)([A-Z]{1,3})(\$?)([1-9]\d{0,6})$/i.exec(token || '')
    if (address) {
      const ref = utils.decode_cell(address[2].toUpperCase() + address[4])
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

const number = (value: Value) =>
  value === formulaBlank ? 0 : typeof value === 'number' || typeof value === 'boolean' ? Number(value) : formulaError

const rank = (value: string | number | boolean) =>
  typeof value === 'number' ? 0 : typeof value === 'string' ? 1 : 2

export function compareConditionalValues(operator: string, left: Value, right: Value): Value {
  if (left === formulaError || right === formulaError) return formulaError
  if (left === formulaBlank) left = typeof right === 'string' ? '' : typeof right === 'boolean' ? false : 0
  if (right === formulaBlank) right = typeof left === 'string' ? '' : typeof left === 'boolean' ? false : 0
  if (typeof left !== typeof right) return compareConditionalValues(operator, rank(left), rank(right))
  if (typeof left === 'string' && typeof right === 'string') {
    left = left.toUpperCase()
    right = right.toUpperCase()
  }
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
    if (value === formulaError) return formulaError
    if (arg.kind === 'ref' && (value === formulaBlank || typeof value === 'string')) continue

    let logical: boolean
    if (typeof value === 'string') {
      // Only scalar TRUE/FALSE text participates; quoted numbers are not numbers.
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

function evaluateFunction(name: string, args: Value[], date1904: boolean): Value {
  if (name === 'ISBLANK') return args.length === 1 ? args[0] === formulaBlank : formulaError
  if (args.includes(formulaError)) return formulaError
  if (name === 'TRUE' || name === 'FALSE') return !args.length ? name === 'TRUE' : formulaError
  const first = number(args[0])
  if (first === formulaError) return formulaError
  if (name === 'NOT') return args.length === 1 ? !first : formulaError
  if (name === 'INT') return args.length === 1 ? Math.floor(first) : formulaError
  const weekdayMode = args.length === 1 ? 1 : number(args[1])
  if (name === 'WEEKDAY' && weekdayMode !== formulaError && [1, 2, 3].includes(weekdayMode) && args.length <= 2) {
    const date = SSF.parse_date_code(first, { date1904 })
    if (!date) return formulaError
    return weekdayMode === 1 ? date.q + 1 : (date.q + 6) % 7 + (weekdayMode === 2 ? 1 : 0)
  }
  return formulaError
}

export function evaluateConditionalFormula(
  formula: Formula, sheet: FormulaSheet, origin: { r: number; c: number }, row: number, col: number
): Value {
  const evaluate = (node: Formula) => evaluateConditionalFormula(node, sheet, origin, row, col)
  switch (formula.kind) {
    case 'literal': return formula.value
    case 'ref': return sheet.value(
      formula.row + (formula.fixedRow ? 0 : row - origin.r),
      formula.col + (formula.fixedCol ? 0 : col - origin.c)
    )
    case 'unary': {
      const value = number(evaluate(formula.argument))
      return value === formulaError ? formulaError : formula.operator === '-' ? -value : value
    }
    case 'call':
      if (formula.name === 'AND' || formula.name === 'OR')
        return evaluateLogical(formula.name, formula.args, evaluate)
      return evaluateFunction(formula.name, formula.args.map(evaluate), sheet.date1904)
    case 'binary': {
      const left = evaluate(formula.left), right = evaluate(formula.right)
      const op = formula.operator
      if (!['+', '-', '*', '/'].includes(op)) return compareConditionalValues(op, left, right)
      const x = number(left), y = number(right)
      if (x === formulaError || y === formulaError || (op === '/' && !y)) return formulaError
      const result = op === '+' ? x + y : op === '-' ? x - y : op === '*' ? x * y : x / y
      return Number.isFinite(result) ? result : formulaError
    }
  }
}
