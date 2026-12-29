import { describe, expect, it } from 'vitest'
import { rangesFor } from './history'

const longest = (days: number | null) => rangesFor(days).at(-1)

describe('the ranges a chart offers', () => {
  it('are the usual ones, up to 90 days, when no more than that is kept', () => {
    expect(rangesFor(90)).toEqual(['1h', '3h', '6h', '12h', '24h', '2d', '7d', '30d', '90d'])
    expect(rangesFor(30)).toEqual(rangesFor(90))
  })

  it('go on for as far back as there is something to show', () => {
    expect(longest(91)).toBe('180d')
    expect(longest(180)).toBe('180d')
    expect(longest(365)).toBe('1y')
    expect(longest(400)).toBe('2y')
    expect(longest(1825)).toBe('5y')
    expect(longest(null)).toBe('5y')
  })
})
