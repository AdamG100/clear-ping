import type { JsonCheck, JsonCheckOperator } from '@/types/probe'

/**
 * Checks of the JSON an API answered: a path into it (`data.items[0].status`),
 * an operator and a value.
 *
 * Pure, with no Node imports: the form checks a path as it is typed, and the
 * HTTP probe, here or on a probe agent, runs the same code over the answer.
 */

export const JSON_CHECK_OPERATORS: readonly JsonCheckOperator[] = ['equals', 'notEquals', 'contains', 'exists', 'lessThan', 'greaterThan']

/** How each operator is worded in the form, and in what a failed check says. */
export const JSON_CHECK_LABEL: Record<JsonCheckOperator, { label: string; expects: string }> = {
  equals: { label: 'equals', expects: 'expected' },
  notEquals: { label: 'does not equal', expects: 'expected anything but' },
  contains: { label: 'contains', expects: 'expected it to contain' },
  exists: { label: 'exists', expects: 'expected it to exist' },
  lessThan: { label: 'is less than', expects: 'expected less than' },
  greaterThan: { label: 'is greater than', expects: 'expected more than' },
}

export const MAX_JSON_CHECKS = 10
export const MAX_JSON_CHECK_VALUE = 500
const MAX_PATH_LENGTH = 200
const MAX_SEGMENTS = 20
/** How much of a value a failed check quotes, so an error stays a line long. */
const QUOTED_LENGTH = 80

export function isJsonCheckOperator(value: unknown): value is JsonCheckOperator {
  return JSON_CHECK_OPERATORS.includes(value as JsonCheckOperator)
}

type Segment = string | number

type ParsedPath = { ok: true; segments: Segment[] } | { ok: false; error: string }

/**
 * A path as the steps it takes: keys and array positions. `data.items[0].status`,
 * `$.data`, `["odd.key"]` and `items.0` (a number between dots is a position
 * only where the thing there is an array) are all read.
 */
export function parsePath(path: string): ParsedPath {
  let text = path.trim()
  if (!text) return { ok: false, error: 'Give the path to look at, such as data.status' }
  if (text.length > MAX_PATH_LENGTH) return { ok: false, error: `A path can be ${MAX_PATH_LENGTH} characters at most` }
  if (text === '$') return { ok: true, segments: [] }
  if (text.startsWith('$.')) text = text.slice(2)
  else if (text.startsWith('$[')) text = text.slice(1)

  const segments: Segment[] = []
  let at = 0

  while (at < text.length) {
    // A dot joins one step to the next, and needs a step after it.
    if (segments.length > 0 && text[at] === '.') {
      at++
      if (at >= text.length) return { ok: false, error: `The path "${path.trim()}" ends with a dot` }
    } else if (segments.length > 0 && text[at] !== '[') {
      return { ok: false, error: `The path "${path.trim()}" needs a dot before "${text.slice(at)}"` }
    }

    if (text[at] === '[') {
      const close = text.indexOf(']', at)
      if (close < 0) return { ok: false, error: `The path "${path.trim()}" has a [ with no ]` }
      const inside = text.slice(at + 1, close).trim()
      const quoted = /^(['"])(.*)\1$/.exec(inside)
      if (quoted) segments.push(quoted[2])
      else if (/^\d+$/.test(inside)) segments.push(Number(inside))
      else return { ok: false, error: `In [${inside}], give a number, or a key in quotes` }
      at = close + 1
    } else {
      let end = at
      while (end < text.length && text[end] !== '.' && text[end] !== '[') end++
      if (end === at) return { ok: false, error: `The path "${path.trim()}" has an empty part` }
      segments.push(text.slice(at, end))
      at = end
    }
    if (segments.length > MAX_SEGMENTS) return { ok: false, error: `A path can go ${MAX_SEGMENTS} levels deep at most` }
  }
  return { ok: true, segments }
}

type Found = { found: true; value: unknown } | { found: false }

/** The value at a path, and whether there is one. Only what the answer holds itself: never what an object inherits. */
export function valueAt(data: unknown, segments: Segment[]): Found {
  let current: unknown = data
  for (const segment of segments) {
    if (Array.isArray(current)) {
      const index = typeof segment === 'number' ? segment : /^\d+$/.test(segment) ? Number(segment) : -1
      if (index < 0 || index >= current.length) return { found: false }
      current = current[index]
    } else if (current !== null && typeof current === 'object' && typeof segment === 'string') {
      if (!Object.prototype.hasOwnProperty.call(current, segment)) return { found: false }
      current = (current as Record<string, unknown>)[segment]
    } else {
      return { found: false }
    }
  }
  return { found: true, value: current }
}

/** What is wrong with a check as it was typed, or null when it is fine. */
export function jsonCheckProblem(check: { path?: unknown; operator?: unknown; value?: unknown }): string | null {
  if (typeof check.path !== 'string') return 'Give the path to look at, such as data.status'
  const path = parsePath(check.path)
  if (!path.ok) return path.error
  if (!isJsonCheckOperator(check.operator)) return `The operator is one of: ${JSON_CHECK_OPERATORS.join(', ')}`
  if (check.operator === 'exists') return null
  if (typeof check.value !== 'string' || check.value.trim() === '') {
    return `Give the value that ${check.path.trim()} ${JSON_CHECK_LABEL[check.operator].label}`
  }
  if (check.value.length > MAX_JSON_CHECK_VALUE) return `A value can be ${MAX_JSON_CHECK_VALUE} characters at most`
  if ((check.operator === 'lessThan' || check.operator === 'greaterThan') && !Number.isFinite(Number(check.value))) {
    return `"${check.value}" is not a number, which ${JSON_CHECK_LABEL[check.operator].label} needs`
  }
  return null
}

/** A value as a failed check quotes it: JSON, and short. */
export function quoteValue(value: unknown): string {
  const text = JSON.stringify(value) ?? String(value)
  return text.length > QUOTED_LENGTH ? `${text.slice(0, QUOTED_LENGTH - 1)}…` : text
}

/** What was typed as a value, read as JSON where it is (a number, true, null, a quoted string) and as plain text where it is not. */
function expectedValue(text: string): unknown {
  try {
    return JSON.parse(text.trim())
  } catch {
    return text
  }
}

/** Whether what the response holds is what was typed, however the typing wrote it: `5`, `true`, `ok`, `"ok"`. */
function sameValue(actual: unknown, text: string): boolean {
  const expected = expectedValue(text)
  if (actual === expected) return true
  if (typeof actual === 'number') return text.trim() !== '' && Number(text) === actual
  if (typeof actual === 'boolean') return text.trim().toLowerCase() === String(actual)
  if (typeof actual === 'string') return actual === text
  if (actual !== null && typeof actual === 'object') {
    try {
      return JSON.stringify(actual) === JSON.stringify(expected)
    } catch {
      return false
    }
  }
  return false
}

/** Why one check does not hold, or null when it does. */
export function checkJson(data: unknown, check: JsonCheck): string | null {
  const path = parsePath(check.path)
  if (!path.ok) return path.error
  const where = check.path.trim()
  const found = valueAt(data, path.segments)

  if (!found.found) {
    // Not being there is what `exists` is about, and is not being equal to anything.
    if (check.operator === 'notEquals') return null
    return check.operator === 'exists' ? `${where} is missing from the response` : `${where} was not found in the response`
  }
  const actual = found.value
  const text = check.value ?? ''
  const expects = JSON_CHECK_LABEL[check.operator].expects

  switch (check.operator) {
    case 'exists':
      return null
    case 'equals':
      return sameValue(actual, text) ? null : `${where} is ${quoteValue(actual)}, ${expects} ${quoteValue(expectedValue(text))}`
    case 'notEquals':
      return sameValue(actual, text) ? `${where} is ${quoteValue(actual)}, ${expects} ${quoteValue(expectedValue(text))}` : null
    case 'contains': {
      const held = Array.isArray(actual) ? actual.some(item => sameValue(item, text)) : typeof actual === 'string' && actual.includes(text)
      return held ? null : `${where} is ${quoteValue(actual)}, ${expects} ${quoteValue(text)}`
    }
    case 'lessThan':
    case 'greaterThan': {
      const number = typeof actual === 'number' ? actual : typeof actual === 'string' && actual.trim() !== '' ? Number(actual) : NaN
      if (!Number.isFinite(number)) return `${where} is ${quoteValue(actual)}, which is not a number`
      const limit = Number(text)
      const holds = check.operator === 'lessThan' ? number < limit : number > limit
      return holds ? null : `${where} is ${quoteValue(actual)}, ${expects} ${limit}`
    }
  }
}

/** The first of the checks that does not hold, as a reading's error, or null when all do. */
export function firstFailedCheck(data: unknown, checks: readonly JsonCheck[]): string | null {
  for (const check of checks) {
    const failed = checkJson(data, check)
    if (failed) return `JSON check failed: ${failed}`
  }
  return null
}
