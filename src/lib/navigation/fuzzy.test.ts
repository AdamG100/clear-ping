import { describe, expect, it } from 'vitest'
import { bestScore, fuzzyScore, rankBy } from './fuzzy'

describe('fuzzy matching', () => {
  it('matches every word, anywhere', () => {
    expect(fuzzyScore('cloud 1', 'Cloudflare 1.1.1.1')).not.toBeNull()
    expect(fuzzyScore('cloud 9', 'Cloudflare 1.1.1.1')).toBeNull()
  })

  it('matches letters in order, tighter ones higher', () => {
    expect(fuzzyScore('mnt', 'Monitors')).not.toBeNull()
    // Spread across a whole text, it is not a match.
    expect(fuzzyScore('mnt', 'Much nicer thing')).toBeNull()
    expect(fuzzyScore('mn', 'Monitors')).toBeNull()
    expect(fuzzyScore('xyz', 'Monitors')).toBeNull()
  })

  it('ranks whole, prefix, word start and inside in that order', () => {
    const scores = ['alerts', 'alerts and more', 'new alerts', 'palerts'].map(text => fuzzyScore('alerts', text)!)
    expect(scores).toEqual([...scores].sort((a, b) => b - a))
    expect(new Set(scores).size).toBe(4)
  })

  it('is not case sensitive and an empty query matches everything', () => {
    expect(fuzzyScore('GOOGLE', 'google dns')).not.toBeNull()
    expect(fuzzyScore('  ', 'anything')).toBe(0)
  })

  it('takes the best of several texts', () => {
    expect(bestScore('8.8', ['Google', '8.8.8.8'])).not.toBeNull()
    expect(bestScore('zzz', ['Google', undefined])).toBeNull()
  })

  it('ranks items, keeping the order of equal ones', () => {
    const items = [{ n: 'Settings' }, { n: 'Alerts' }, { n: 'Alert rules' }, { n: 'Routing' }]
    expect(rankBy(items, 'alert', item => [item.n]).map(item => item.n)).toEqual(['Alerts', 'Alert rules'])
    expect(rankBy(items, '', item => [item.n])).toBe(items)
  })
})
