import type { BlacklistReading, ProbeConfig, ProbeResult } from '@/types/probe'
import { parseBlacklistTarget } from './blacklist/address'
import { listsFor } from './blacklist/lists'
import { checkBlacklists, type BlacklistResolver } from './blacklist/lookup'
import { dqsKeyOf } from './blacklist/settings'
import { failedProbe } from './result'
import { logReading } from './log'

/**
 * Blacklist probe.
 *
 * Asks public DNS blocklists whether an address, a range or a domain is on
 * them. It is up while it is on none and down, with the lists, when it is on
 * any. The lists that were asked, those it is on (with the codes, the reason
 * and where to ask for removal) and those that could not be asked are kept in
 * the reading. Lists are asked from the dashboard only, every few hours
 * whatever interval the monitor is given, as they ban whoever asks too often.
 *
 * When not one list could be asked (a resolver they all refuse, a network that
 * is down) nothing is known: the result says so and is not kept as a reading
 * (see `isNotRecorded`), so the monitor stays grey and alerts on nothing.
 */

export interface BlacklistEnvironment {
  now?: () => number
  resolver?: BlacklistResolver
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

  const reading: BlacklistReading = await checkBlacklists(subject, {
    lists: listsFor(subject.kind, config.lists),
    dqsKey: dqsKeyOf(config),
    resolverAddress: config.resolver,
    resolver: environment.resolver,
  })

  if (reading.lookup === 'error') {
    const why = reading.unchecked[0]?.why
    console.log(`[Blacklist] ${subject.text}: no list could be checked${why ? `: ${why}` : ''}`)
    return failedProbe(
      targetId,
      timestamp,
      reading.unchecked.length > 0
        ? `None of the ${reading.unchecked.length} lists could be checked: ${why}`
        : `${subject.text} cannot be asked of any list chosen: none of them takes that kind of address`,
      { details: { blacklist: reading } }
    )
  }

  if (reading.listed.length > 0) {
    const names = [...new Set(reading.listed.map(listing => listing.name))]
    return failedProbe(targetId, timestamp, `Listed on ${names.length}: ${named(names)}`, { details: { blacklist: reading } })
  }

  const result: ProbeResult = { targetId, timestamp, latency: null, packetLoss: 0, jitter: null, success: true, details: { blacklist: reading } }
  logReading(result, `[Blacklist] ${subject.text}: not listed on ${reading.checked} lists`)
  return result
}
