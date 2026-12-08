import type { ProbeConfig, ProbeType } from '@/types/probe'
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
  return chosen
}

/** Kinds that are not on a schedule of their own choosing, so are not offered an interval. */
export function hasOwnCadence(probeType: ProbeType): boolean {
  return probeType === 'heartbeat' || probeType === 'domainExpiry'
}

/**
 * Kinds that are only ever taken from the dashboard, so where a monitor is
 * "probed from" is not a choice: a cron job calls the dashboard, and the
 * registries a domain is looked up at are asked from it.
 */
export function runsHereOnly(probeType: ProbeType): boolean {
  return probeType === 'heartbeat' || probeType === 'domainExpiry'
}
