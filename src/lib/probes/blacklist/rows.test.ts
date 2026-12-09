import { describe, expect, it } from 'vitest'
import type { BlacklistReading } from '@/types/probe'
import { blacklistRows, countRows, filterRows, summaryOf } from './rows'

const reading: BlacklistReading = {
  checked: 4,
  addresses: 2,
  results: [
    { list: 'spamcop', state: 'clean' },
    { list: 'zen', state: 'listed', hits: [{ address: '192.0.2.1', codes: ['127.0.0.2'] }, { address: '192.0.2.2', codes: ['127.0.0.4'] }] },
    { list: 'barracuda', state: 'unanswered', why: 'it did not answer in time' },
    { list: 'abuse-ro', state: 'clean' },
    { list: 'dbl', state: 'listed', hits: [{ address: 'example.net', codes: ['127.0.1.2'] }], hitCount: 1 },
    { list: 'snds-red', state: 'clean' },
  ],
}

describe('blacklistRows', () => {
  const rows = blacklistRows(reading)

  it('puts the lists that have it first, then those that did not answer, then the rest A to Z', () => {
    expect(rows.map(row => row.id)).toEqual(['dbl', 'zen', 'barracuda', 'abuse-ro', 'snds-red', 'spamcop'])
  })

  it('says what is known of each list, with how many addresses it has', () => {
    expect(rows.find(row => row.id === 'zen')).toMatchObject({ name: 'Spamhaus ZEN', kind: 'ip', ipv6: true, state: 'listed', listedCount: 2, url: expect.stringContaining('spamhaus') })
    expect(rows.find(row => row.id === 'barracuda')).toMatchObject({ state: 'unanswered', why: 'it did not answer in time' })
    expect(rows.find(row => row.id === 'dbl')?.kind).toBe('domain')
  })

  it('filters and counts', () => {
    expect(countRows(rows)).toEqual({ all: 6, listed: 2, clean: 3, unanswered: 1 })
    expect(filterRows(rows, 'clean').map(row => row.id)).toEqual(['abuse-ro', 'snds-red', 'spamcop'])
    expect(filterRows(rows, 'all')).toHaveLength(6)
  })

  it('summarises what it is of', () => {
    expect(summaryOf(rows)).toEqual({ lists: 6, ip: 5, domain: 1, snds: true, listed: 2 })
    expect(blacklistRows(undefined)).toEqual([])
  })
})
