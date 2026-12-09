import type { BlacklistReading, ProbeConfig, ProbeResult } from '@/types/probe'
import { parseBlacklistTarget } from './blacklist/address'
import { isSndsList, listsFor } from './blacklist/lists'
import { checkBlacklists, type BlacklistResolver } from './blacklist/lookup'
import { lookupNames } from './blacklist/names'
import { dqsKeyOf } from './blacklist/settings'
import { sndsSource, type SndsFeeds } from './blacklist/snds'
import { listedNames, listsListing } from './blacklist/standing'
import { failedProbe } from './result'
import { logReading } from './log'

/**
 * Blacklist probe.
 *
 * Asks public DNS blocklists whether a set of addresses, ranges and domains is
 * on them. It is up while it is on none and down, with the lists, when it is on
 * any. How every list answered (the addresses it has, with codes and reason, or
 * why it could not be asked) is kept in the reading, with what the addresses
 * are called. Lists are asked from the dashboard only, every few hours whatever
 * interval the monitor is given, as they ban whoever asks too often.
 *
 * When not one list could be asked (a resolver they all refuse, a network that
 * is down) nothing is known: the result says so and is not kept as a reading
 * (see `isNotRecorded`), so the monitor stays grey and alerts on nothing.
 */

export interface BlacklistEnvironment {
  now?: () => number
  resolver?: BlacklistResolver
  /** Microsoft's SNDS feeds, or null for no key. Otherwise the dashboard's own (a process without one has no key). */
  snds?: SndsFeeds | null
  /** What the addresses are called. Otherwise looked up, unless a resolver is given (a test's). */
  names?: Record<string, string>
}

/** The names of the lists a monitor is on, without a long list running on. */
function named(names: string[]): string {
  const shown = names.slice(0, 8).join(', ')
  return names.length > 8 ? `${shown} and ${names.length - 8} more` : shown
}

/** A result that says what the check could not find out, and is neither up nor down. */
export function isNotChecked(result: Pick<ProbeResult, 'details'>): boolean {
  return result.details?.blacklist?.lookup === 'error'
}

export async function executeBlacklistProbe(
  targetId: string,
  host: string,
  config: ProbeConfig = {},
  environment: BlacklistEnvironment = {}
): Promise<ProbeResult> {
  const timestamp = new Date((environment.now ?? Date.now)())
  const parsed = parseBlacklistTarget(host)
  if (!parsed.ok) return failedProbe(targetId, timestamp, parsed.error)
  const { subject } = parsed

  const lists = [...(subject.ips.length > 0 ? listsFor('ip', config.lists) : []), ...(subject.domains.length > 0 ? listsFor('domain', config.lists) : [])]
  // Fetched only when a list needs it, and by the dashboard, which holds the key.
  const snds = environment.snds !== undefined ? environment.snds : lists.some(isSndsList) ? await sndsSource()?.() ?? null : null

  const [found, names] = await Promise.all([
    checkBlacklists(subject, {
      lists,
      snds,
      dqsKey: dqsKeyOf(config),
      resolverAddress: config.resolver,
      resolver: environment.resolver,
    }),
    environment.names ?? (environment.resolver ? {} : lookupNames(subject, { resolverAddress: config.resolver })),
  ])
  const reading: BlacklistReading = { ...found, ...(Object.keys(names).length > 0 ? { names } : {}) }
  const what = subject.text.length > 60 ? `${subject.text.slice(0, 57)}...` : subject.text

  if (reading.lookup === 'error') {
    const why = (reading.results.find(result => result.why && !result.needsKey) ?? reading.results.find(result => result.why))?.why
    console.log(`[Blacklist] ${what}: no list could be checked${why ? `: ${why}` : ''}`)
    return failedProbe(
      targetId,
      timestamp,
      reading.results.length > 0 && !reading.results.every(result => result.needsKey)
        ? `None of the ${reading.results.length} lists could be checked: ${why}`
        : reading.sndsKeyMissing
          ? 'Only Microsoft SNDS lists are chosen and no SNDS key is set: add one in Settings'
          : `${what} cannot be asked of any list chosen: none of them takes that kind of address`,
      { details: { blacklist: reading } }
    )
  }

  if (listsListing(reading) > 0) {
    const names = listedNames(reading)
    return failedProbe(targetId, timestamp, `Listed on ${names.length}: ${named(names)}`, { details: { blacklist: reading } })
  }

  const result: ProbeResult = { targetId, timestamp, latency: null, packetLoss: 0, jitter: null, success: true, details: { blacklist: reading } }
  logReading(result, `[Blacklist] ${what}: not listed on ${reading.checked} lists`)
  return result
}
