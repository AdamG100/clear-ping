import { blacklistById } from './lists'
import type { BlacklistListResult, BlacklistReading } from '@/types/probe'

/** Where a blacklist check stands, in the words of the Blacklists page. */
export type BlacklistStanding =
  | { state: 'unchecked'; label: 'Not checked yet' }
  | { state: 'error'; label: "Couldn't check" }
  | { state: 'listed'; label: string; lists: number }
  | { state: 'clean'; label: 'Clean' }

/** The result of every list asked. A reading from before results were kept has none, and reads as not checked yet. */
export function resultsOf(reading: BlacklistReading | undefined): BlacklistListResult[] {
  return Array.isArray(reading?.results) ? reading.results : []
}

/** How many different lists have it. */
export function listsListing(reading: BlacklistReading | undefined): number {
  return resultsOf(reading).filter(result => result.state === 'listed').length
}

/** How many addresses a list has: the count kept when its hits were cut short, or the hits themselves. */
export const hitsOf = (result: BlacklistListResult): number => result.hitCount ?? result.hits?.length ?? 0

/** The names of the lists that have it, for a message. */
export function listedNames(reading: BlacklistReading | undefined): string[] {
  return resultsOf(reading)
    .filter(result => result.state === 'listed')
    .map(result => blacklistById(result.list)?.name ?? result.list)
}

/**
 * Where a check stands from its newest reading, or none yet. A check that
 * could ask no list at all is not clean: nothing is known.
 */
export function blacklistStanding(reading: BlacklistReading | undefined): BlacklistStanding {
  if (!reading || !Array.isArray(reading.results)) return { state: 'unchecked', label: 'Not checked yet' }
  const lists = listsListing(reading)
  if (lists > 0) return { state: 'listed', label: `Listed on ${lists}`, lists }
  if (reading.lookup === 'error' || reading.checked === 0) return { state: 'error', label: "Couldn't check" }
  return { state: 'clean', label: 'Clean' }
}
