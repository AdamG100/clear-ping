import { describe, expect, it } from 'vitest'
import { checkJson, firstFailedCheck, jsonCheckProblem, parsePath, valueAt } from './json-check'

const answer = {
  status: 'ok',
  count: 7,
  healthy: true,
  nothing: null,
  data: { items: [{ status: 'ready', tags: ['a', 'b'] }, { status: 'busy' }], 'odd.key': 3 },
}

function lookup(path: string) {
  const parsed = parsePath(path)
  if (!parsed.ok) throw new Error(parsed.error)
  return valueAt(answer, parsed.segments)
}

describe('parsePath', () => {
  it('reads keys, positions and quoted keys', () => {
    expect(parsePath('data.items[0].status')).toEqual({ ok: true, segments: ['data', 'items', 0, 'status'] })
    expect(parsePath('$.status')).toEqual({ ok: true, segments: ['status'] })
    expect(parsePath('data["odd.key"]')).toEqual({ ok: true, segments: ['data', 'odd.key'] })
    expect(parsePath("data['odd.key']")).toEqual({ ok: true, segments: ['data', 'odd.key'] })
    expect(parsePath('$')).toEqual({ ok: true, segments: [] })
    expect(parsePath('[0].id')).toEqual({ ok: true, segments: [0, 'id'] })
    expect(parsePath('items[0][1]')).toEqual({ ok: true, segments: ['items', 0, 1] })
  })

  it('says what is wrong with a path that is not one', () => {
    expect(parsePath('')).toMatchObject({ ok: false })
    expect(parsePath('data.')).toMatchObject({ ok: false, error: expect.stringContaining('ends with a dot') })
    expect(parsePath('data..x')).toMatchObject({ ok: false, error: expect.stringContaining('empty part') })
    expect(parsePath('data[0')).toMatchObject({ ok: false, error: expect.stringContaining('no ]') })
    expect(parsePath('data[x]')).toMatchObject({ ok: false })
    expect(parsePath('data[0]x')).toMatchObject({ ok: false, error: expect.stringContaining('needs a dot') })
  })
})

describe('valueAt', () => {
  it('finds what is there, null included', () => {
    expect(lookup('data.items[0].status')).toEqual({ found: true, value: 'ready' })
    expect(lookup('nothing')).toEqual({ found: true, value: null })
    expect(lookup('data.items.1.status')).toEqual({ found: true, value: 'busy' })
    expect(lookup('data["odd.key"]')).toEqual({ found: true, value: 3 })
  })

  it('finds nothing where nothing is', () => {
    expect(lookup('data.items[2]')).toEqual({ found: false })
    expect(lookup('missing.deeper')).toEqual({ found: false })
    expect(lookup('status.length')).toEqual({ found: false })
  })

  it('never reaches what an object only inherits', () => {
    expect(lookup('constructor')).toEqual({ found: false })
    expect(lookup('data.__proto__')).toEqual({ found: false })
    expect(lookup('toString')).toEqual({ found: false })
  })
})

describe('checkJson', () => {
  it('equals, with the value read the way it was written', () => {
    expect(checkJson(answer, { path: 'status', operator: 'equals', value: 'ok' })).toBeNull()
    expect(checkJson(answer, { path: 'status', operator: 'equals', value: '"ok"' })).toBeNull()
    expect(checkJson(answer, { path: 'count', operator: 'equals', value: '7' })).toBeNull()
    expect(checkJson(answer, { path: 'healthy', operator: 'equals', value: 'true' })).toBeNull()
    expect(checkJson(answer, { path: 'nothing', operator: 'equals', value: 'null' })).toBeNull()
  })

  it('says what it found and what it wanted', () => {
    expect(checkJson(answer, { path: 'status', operator: 'equals', value: 'error' })).toBe('status is "ok", expected "error"')
    expect(checkJson(answer, { path: 'count', operator: 'equals', value: '8' })).toBe('count is 7, expected 8')
  })

  it('does not equal', () => {
    expect(checkJson(answer, { path: 'status', operator: 'notEquals', value: 'error' })).toBeNull()
    expect(checkJson(answer, { path: 'status', operator: 'notEquals', value: 'ok' })).toBe('status is "ok", expected anything but "ok"')
    // Not being there is not being equal.
    expect(checkJson(answer, { path: 'gone', operator: 'notEquals', value: 'ok' })).toBeNull()
  })

  it('contains, in text and in a list', () => {
    expect(checkJson(answer, { path: 'status', operator: 'contains', value: 'k' })).toBeNull()
    expect(checkJson(answer, { path: 'data.items[0].tags', operator: 'contains', value: 'b' })).toBeNull()
    expect(checkJson(answer, { path: 'data.items[0].tags', operator: 'contains', value: 'z' })).toBe('data.items[0].tags is ["a","b"], expected it to contain "z"')
    expect(checkJson(answer, { path: 'count', operator: 'contains', value: '7' })).toContain('expected it to contain')
  })

  it('exists, with null as present', () => {
    expect(checkJson(answer, { path: 'nothing', operator: 'exists' })).toBeNull()
    expect(checkJson(answer, { path: 'data.items[1].status', operator: 'exists' })).toBeNull()
    expect(checkJson(answer, { path: 'data.items[1].tags', operator: 'exists' })).toBe('data.items[1].tags is missing from the response')
  })

  it('compares numbers, and says when it is not one', () => {
    expect(checkJson(answer, { path: 'count', operator: 'lessThan', value: '10' })).toBeNull()
    expect(checkJson(answer, { path: 'count', operator: 'lessThan', value: '7' })).toBe('count is 7, expected less than 7')
    expect(checkJson(answer, { path: 'count', operator: 'greaterThan', value: '3' })).toBeNull()
    expect(checkJson(answer, { path: 'count', operator: 'greaterThan', value: '9' })).toBe('count is 7, expected more than 9')
    expect(checkJson(answer, { path: 'status', operator: 'greaterThan', value: '1' })).toBe('status is "ok", which is not a number')
  })

  it('says a path that is not in the answer', () => {
    expect(checkJson(answer, { path: 'data.items[5].status', operator: 'equals', value: 'x' })).toBe('data.items[5].status was not found in the response')
  })

  it('quotes a long value in part, so an error stays a line', () => {
    const long = { text: 'x'.repeat(500) }
    const failed = checkJson(long, { path: 'text', operator: 'equals', value: 'y' })!
    expect(failed.length).toBeLessThan(150)
    expect(failed).toContain('…')
  })
})

describe('firstFailedCheck', () => {
  it('is null when every check holds', () => {
    expect(firstFailedCheck(answer, [
      { path: 'status', operator: 'equals', value: 'ok' },
      { path: 'count', operator: 'lessThan', value: '10' },
    ])).toBeNull()
  })

  it('names the first that fails', () => {
    expect(firstFailedCheck(answer, [
      { path: 'status', operator: 'equals', value: 'ok' },
      { path: 'count', operator: 'greaterThan', value: '10' },
      { path: 'healthy', operator: 'equals', value: 'false' },
    ])).toBe('JSON check failed: count is 7, expected more than 10')
  })

  it('has nothing to fail on no checks', () => {
    expect(firstFailedCheck(answer, [])).toBeNull()
  })
})

describe('jsonCheckProblem', () => {
  it('accepts a check that is whole', () => {
    expect(jsonCheckProblem({ path: 'a.b', operator: 'equals', value: 'x' })).toBeNull()
    expect(jsonCheckProblem({ path: 'a.b', operator: 'exists' })).toBeNull()
    expect(jsonCheckProblem({ path: 'a.b', operator: 'lessThan', value: '3' })).toBeNull()
  })

  it('asks for what is missing', () => {
    expect(jsonCheckProblem({ path: '', operator: 'equals', value: 'x' })).toContain('path')
    expect(jsonCheckProblem({ path: 'a', operator: 'equals', value: '' })).toBe('Give the value that a equals')
    expect(jsonCheckProblem({ path: 'a', operator: 'nope', value: 'x' })).toContain('operator')
    expect(jsonCheckProblem({ path: 'a', operator: 'greaterThan', value: 'many' })).toContain('not a number')
  })
})
