import type { ProbeResult } from '@/types/probe'
import { isNotChecked } from './blacklist'
import { isNotRecorded as domainNotLookedUp } from './domain'

/**
 * A result that says what a lookup could not find out (a domain whose registry
 * has no RDAP service, no blocklist that could be asked) rather than anything
 * about the monitor. It is told to whoever asked and not kept as a reading,
 * and nothing is alerted on.
 */
export function isNotRecorded(result: Pick<ProbeResult, 'details'>): boolean {
  return domainNotLookedUp(result) || isNotChecked(result)
}
