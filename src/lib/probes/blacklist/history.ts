import type { BlacklistReading } from '@/types/probe'
import { hitsOf, resultsOf } from './standing'

/**
 * How many of a check's addresses each list had, day by day, from the readings
 * kept: the figures under "7 days" on the check's page. Pure.
 */

export const HISTORY_DAYS = 7
const DAY_MS = 24 * 60 * 60 * 1000

export interface BlacklistHistory {
  /** When the last day ends: the days are the 24 hours before it, and the 6 before those, oldest first. */
  end: number
  days: number
  /** For each list that had an address in the period, the most addresses it had in each day, oldest day first. */
  lists: Record<string, number[]>
}

export function blacklistHistory(rows: { timestamp: number; details?: { blacklist?: BlacklistReading } | null }[], end: number, days = HISTORY_DAYS): BlacklistHistory {
  const lists: Record<string, number[]> = {}
  for (const row of rows) {
    const day = days - 1 - Math.floor((end - row.timestamp) / DAY_MS)
    if (day < 0 || day >= days) continue
    for (const result of resultsOf(row.details?.blacklist)) {
      if (result.state !== 'listed') continue
      const counts = (lists[result.list] ??= Array(days).fill(0))
      counts[day] = Math.max(counts[day], hitsOf(result))
    }
  }
  return { end, days, lists }
}
