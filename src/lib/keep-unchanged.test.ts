import { describe, expect, it } from 'vitest'
import { keepUnchanged } from './keep-unchanged'

describe('keepUnchanged', () => {
  it('gives back the held copy when nothing differs', () => {
    const held = [{ id: 'a', at: new Date(1000), tags: ['x'] }, { id: 'b', at: new Date(2000), tags: [] as string[] }]
    const read = [{ id: 'a', at: new Date(1000), tags: ['x'] }, { id: 'b', at: new Date(2000), tags: [] as string[] }]
    expect(keepUnchanged(held, read)).toBe(held)
  })

  it('keeps the objects that match and takes the ones that changed', () => {
    const held = [{ id: 'a', ms: 1 }, { id: 'b', ms: 2 }]
    const read = [{ id: 'a', ms: 1 }, { id: 'b', ms: 3 }]
    const kept = keepUnchanged(held, read)
    expect(kept).not.toBe(held)
    expect(kept[0]).toBe(held[0])
    expect(kept[1]).not.toBe(held[1])
    expect(kept).toEqual(read)
  })

  it('sees a key that appeared or went, and a list that grew', () => {
    expect(keepUnchanged({ a: 1 }, { a: 1, b: 2 })).toEqual({ a: 1, b: 2 })
    expect(keepUnchanged({ a: 1, b: 2 }, { a: 1 })).toEqual({ a: 1 })
    expect(keepUnchanged([1], [1, 2])).toEqual([1, 2])
    expect(keepUnchanged({ a: undefined }, {})).toEqual({})
  })

  it('compares dates by the moment they name', () => {
    const held = { at: new Date(5) }
    expect(keepUnchanged(held, { at: new Date(5) })).toBe(held)
    expect(keepUnchanged(held, { at: new Date(6) }).at.getTime()).toBe(6)
  })

  it('takes anything of another kind as read', () => {
    expect(keepUnchanged(null, { a: 1 })).toEqual({ a: 1 })
    expect(keepUnchanged([1], { a: 1 })).toEqual({ a: 1 })
  })
})
