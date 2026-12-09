import { describe, expect, it } from 'vitest'
import type { BlacklistReading } from '@/types/probe'
import { blacklistHistory } from './history'

const DAY = 86_400_000
const end = Date.UTC(2026, 11, 9, 12)
const reading = (listed: Record<string, number>): { blacklist: BlacklistReading } => ({
  blacklist: {
    checked: 2,
    addresses: 4,
    results: Object.entries(listed).map(([list, count]) => ({
      list,
      state: 'listed' as const,
      hits: Array.from({ length: count }, (_, index) => ({ address: `192.0.2.${index}`, codes: ['127.0.0.2'] })),
    })),
  },
})

describe('blacklistHistory', () => {
  it('counts the addresses a list had in each of the last days, the most of the day', () => {
    const history = blacklistHistory(
      [
        { timestamp: end - 6 * DAY - 1000, details: reading({ zen: 1 }) },
        { timestamp: end - 3 * 3_600_000, details: reading({ zen: 2, spamcop: 1 }) },
        { timestamp: end - 6 * 3_600_000, details: reading({ zen: 1 }) },
        { timestamp: end - 8 * DAY, details: reading({ zen: 9 }) },
        { timestamp: end - DAY - 1000, details: {} },
      ],
      end
    )
    expect(history.lists.zen).toEqual([1, 0, 0, 0, 0, 0, 2])
    expect(history.lists.spamcop).toEqual([0, 0, 0, 0, 0, 0, 1])
  })

  it('leaves out a list that never had an address', () => {
    expect(blacklistHistory([{ timestamp: end - 1000, details: reading({}) }], end).lists).toEqual({})
  })
})
