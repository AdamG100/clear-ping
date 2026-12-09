import type { BlacklistReading } from '@/types/probe'

/** Where a blacklist check stands, in the words of the Blacklists page. */
export type BlacklistStanding =
  | { state: 'unchecked'; label: 'Not checked yet' }
  | { state: 'error'; label: "Couldn't check" }
  | { state: 'listed'; label: string; lists: number }
  | { state: 'clean'; label: 'Clean' }

/** How many different lists have it: a range listed twice on one list counts that list once. */
export function listsListing(reading: BlacklistReading): number {
  return new Set(reading.listed.map(each => each.list)).size
}

/**
 * Where a check stands from its newest reading, or none yet. A check that
 * could ask no list at all is not clean: nothing is known.
 */
export function blacklistStanding(reading: BlacklistReading | undefined): BlacklistStanding {
  if (!reading) return { state: 'unchecked', label: 'Not checked yet' }
  if (reading.listed.length > 0) {
    const lists = listsListing(reading)
    return { state: 'listed', label: `Listed on ${lists}`, lists }
  }
  if (reading.lookup === 'error' || reading.checked === 0) return { state: 'error', label: "Couldn't check" }
  return { state: 'clean', label: 'Clean' }
}
