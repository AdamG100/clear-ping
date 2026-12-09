import { TIME_RANGE_CONFIG, type ProbeConfig, type ProbeType, type TimeRange } from '@/types/probe'
import { blacklistCheckSeconds } from '../probes/blacklist/cadence'
import { DOMAIN_CHECK_SECONDS } from '../probes/domain/cadence'
import { DEFAULT_HEARTBEAT_PERIOD, MIN_HEARTBEAT_PERIOD } from '../heartbeat/timing'

/**
 * How often a monitor is expected to have a reading, which the reports use to
 * tell a quiet monitor from one that was not being watched.
 *
 * What the person chose, except for two kinds that do not run on an interval:
 * a cron job has a reading about as often as it runs, and a domain is looked up
 * twice a day. Pure, as the form and the server both use it.
 */
export function readingEvery(probeType: ProbeType, config: ProbeConfig | undefined, chosen: number): number {
  if (probeType === 'heartbeat') return Math.min(86_400, Math.max(MIN_HEARTBEAT_PERIOD, config?.period ?? DEFAULT_HEARTBEAT_PERIOD))
  if (probeType === 'domainExpiry') return DOMAIN_CHECK_SECONDS
  if (probeType === 'blacklist') return blacklistCheckSeconds(config?.checkHours)
  return chosen
}

/** Kinds that are not on a schedule of their own choosing, so are not offered an interval. */
export function hasOwnCadence(probeType: ProbeType): boolean {
  return probeType === 'heartbeat' || probeType === 'domainExpiry' || probeType === 'blacklist'
}

/**
 * Kinds that are only ever taken from the dashboard, so where a monitor is
 * "probed from" is not a choice: a cron job calls the dashboard, and the
 * registries a domain is looked up at and the blocklists are asked from it.
 */
export function runsHereOnly(probeType: ProbeType): boolean {
  return probeType === 'heartbeat' || probeType === 'domainExpiry' || probeType === 'blacklist'
}

const RANGE_HOURS: readonly (readonly [TimeRange, number])[] = Object.entries(TIME_RANGE_CONFIG).map(([range, { hours }]) => [range as TimeRange, hours])

/** How many readings the shortest range a monitor is offered has to hold. */
const READINGS_IN_RANGE = 3

/**
 * The shortest time range worth showing for a monitor: one that holds a few of
 * its readings. A cron job that runs daily has nothing to show in the last hour.
 */
export function shortestRange(probeType: ProbeType, config: ProbeConfig | undefined, chosen: number): TimeRange {
  const needed = (readingEvery(probeType, config, chosen) * READINGS_IN_RANGE) / 3600
  return (RANGE_HOURS.find(([, hours]) => hours >= needed) ?? RANGE_HOURS[RANGE_HOURS.length - 1])[0]
}

/** A domain's page has no time range: its lookups are a few a day, and the last 30 days of them are shown. A blacklist monitor's too. */
export const DOMAIN_RANGE: TimeRange = '30d'

/** The range to show: the one chosen, or the shortest the monitor can fill when that is longer. */
export function rangeFor(probeType: ProbeType, config: ProbeConfig | undefined, interval: number, chosen: TimeRange): TimeRange {
  if (probeType === 'domainExpiry' || probeType === 'blacklist') return DOMAIN_RANGE
  const shortest = shortestRange(probeType, config, interval)
  return RANGE_HOURS.findIndex(([range]) => range === chosen) < RANGE_HOURS.findIndex(([range]) => range === shortest) ? shortest : chosen
}
