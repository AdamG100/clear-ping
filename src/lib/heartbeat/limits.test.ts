import { describe, expect, it } from 'vitest'
import { Limiter } from './limits'

describe('Limiter', () => {
  it('lets a key through up to the most in a minute, and then not', () => {
    const limiter = new Limiter()
    expect([1, 2, 3, 4].map(i => limiter.allow('a', 3, i * 1000))).toEqual([true, true, true, false])
  })

  it('lets it through again as the minute passes', () => {
    const limiter = new Limiter()
    for (let i = 0; i < 3; i++) limiter.allow('a', 3, i * 1000)
    expect(limiter.allow('a', 3, 30_000)).toBe(false)
    expect(limiter.allow('a', 3, 61_000)).toBe(true)
  })

  it('keeps one key from using up another', () => {
    const limiter = new Limiter()
    for (let i = 0; i < 5; i++) limiter.allow('a', 1, 0)
    expect(limiter.allow('b', 1, 0)).toBe(true)
  })
})
