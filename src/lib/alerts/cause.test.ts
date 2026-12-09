import { describe, expect, it } from 'vitest'
import { likelyCause } from './cause'

describe('likelyCause of a blocklist listing', () => {
  const listing = (name: string) => ({ list: name, name, codes: ['127.0.0.2'] })
  const reading = (names: string[]) => ({
    success: false,
    errorMessage: 'Listed',
    packetLoss: 100,
    latency: null,
    details: { blacklist: { checked: 10, unchecked: [], addresses: 1, listed: names.map(listing) } },
  })

  it('names the lists it is on', () => {
    expect(likelyCause(reading(['Spamhaus ZEN', 'SpamCop']), Date.now())).toBe('it is listed on Spamhaus ZEN, SpamCop')
  })

  it('says how many more when there are many', () => {
    const names = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h']
    expect(likelyCause(reading(names), Date.now())).toBe('it is listed on a, b, c, d, e, f and 2 more')
  })
})
