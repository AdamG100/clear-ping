import { describe, expect, it } from 'vitest'
import type { BlacklistListResult, BlacklistReading } from '@/types/probe'
import { blacklistStanding, hitsOf, listedNames, listsListing, resultsOf } from './standing'

const reading = (changes: Partial<BlacklistReading>): BlacklistReading => ({ checked: 30, results: [{ list: 'zen', state: 'clean' }], addresses: 1, ...changes })
const listed = (list: string, hits = 1): BlacklistListResult => ({
  list,
  state: 'listed',
  hits: Array.from({ length: hits }, (_, index) => ({ address: `192.0.2.${index + 1}`, codes: ['127.0.0.2'] })),
})

describe('blacklistStanding', () => {
  it('is not checked yet before a reading, or for one from before results were kept', () => {
    expect(blacklistStanding(undefined)).toEqual({ state: 'unchecked', label: 'Not checked yet' })
    expect(blacklistStanding({ checked: 3, addresses: 1 } as unknown as BlacklistReading).state).toBe('unchecked')
    expect(resultsOf({ checked: 3 } as unknown as BlacklistReading)).toEqual([])
  })

  it('is clean when nothing lists it', () => {
    expect(blacklistStanding(reading({}))).toEqual({ state: 'clean', label: 'Clean' })
  })

  it('counts each list once however many addresses are on it', () => {
    const standing = blacklistStanding(reading({ addresses: 2, results: [listed('zen', 2), listed('spamcop'), { list: 'barracuda', state: 'clean' }] }))
    expect(standing).toEqual({ state: 'listed', label: 'Listed on 2', lists: 2 })
  })

  it('is not clean when no list could be asked', () => {
    expect(blacklistStanding(reading({ checked: 0, lookup: 'error' })).state).toBe('error')
    expect(blacklistStanding(reading({ checked: 0 })).label).toBe("Couldn't check")
  })
})

describe('what a reading says of its lists', () => {
  it('names the lists that have it, and counts the addresses on one', () => {
    const one = reading({ results: [listed('zen', 3), { list: 'spamcop', state: 'unanswered', why: 'it did not answer in time' }] })
    expect(listedNames(one)).toEqual(['Spamhaus ZEN'])
    expect(listsListing(one)).toBe(1)
    expect(hitsOf(listed('zen', 3))).toBe(3)
    expect(hitsOf({ ...listed('zen', 50), hitCount: 120 })).toBe(120)
  })
})
