import type { ProbeConfig } from '@/types/probe'

/**
 * When a cron job's run counts as missed.
 *
 * A job calls its monitor's URL each time it runs. It is expected every
 * `period`; a ping later than that by more than the `grace` is a run that did
 * not happen. Pure: the scheduler asks it what is overdue, and the monitor's
 * page words what it is waiting for.
 */

export const MIN_HEARTBEAT_PERIOD = 60
export const MAX_HEARTBEAT_PERIOD = 31 * 86_400
export const MAX_HEARTBEAT_GRACE = 7 * 86_400
export const DEFAULT_HEARTBEAT_PERIOD = 3600
export const DEFAULT_HEARTBEAT_GRACE = 300

/** How often a missed run is noted again while the job stays silent: as often as it was due, within a minute and an hour. */
export function missedEvery(periodSeconds: number): number {
  return Math.min(3600, Math.max(60, periodSeconds))
}

export function periodOf(config: Pick<ProbeConfig, 'period'> | undefined): number {
  return config?.period ?? DEFAULT_HEARTBEAT_PERIOD
}

export function graceOf(config: Pick<ProbeConfig, 'grace'> | undefined): number {
  return config?.grace ?? DEFAULT_HEARTBEAT_GRACE
}

/** The moment after which the next ping is late, in epoch milliseconds. */
export function deadlineAt(lastHeardAt: number, periodSeconds: number, graceSeconds: number): number {
  return lastHeardAt + (periodSeconds + graceSeconds) * 1000
}

export interface HeartbeatClock {
  now: number
  /**
   * When the job was last heard from, or when the wait began if it never was:
   * the later of its last ping and the monitor being made, changed or resumed.
   */
  heardAt: number
  /** When a missed run was last noted, if one was. */
  missedAt: number | null
  period: number
  grace: number
}

/** Whether a missed run is to be noted now: it is overdue and has not been said lately. */
export function missIsDue(clock: HeartbeatClock): boolean {
  const deadline = deadlineAt(clock.heardAt, clock.period, clock.grace)
  if (clock.now <= deadline) return false
  // Noted once at the deadline, then again as often as a run was due.
  if (clock.missedAt === null || clock.missedAt < deadline) return true
  return clock.now - clock.missedAt >= missedEvery(clock.period) * 1000
}

/** "45 seconds", "5 minutes", "1 hour 5 minutes", "2 days": a length of time as it is read out. */
export function formatDuration(seconds: number): string {
  const total = Math.max(0, Math.round(seconds))
  if (total < 60) return `${total} second${total === 1 ? '' : 's'}`
  const days = Math.floor(total / 86_400)
  const hours = Math.floor((total % 86_400) / 3600)
  const minutes = Math.floor((total % 3600) / 60)
  const part = (count: number, unit: string) => (count > 0 ? [`${count} ${unit}${count === 1 ? '' : 's'}`] : [])
  if (days > 0) return [...part(days, 'day'), ...part(hours, 'hour')].join(' ')
  return [...part(hours, 'hour'), ...part(minutes, 'minute')].join(' ')
}

/** What a missed run's reading says. */
export function missedMessage(clock: Pick<HeartbeatClock, 'now' | 'heardAt' | 'period' | 'grace'>, everHeard: boolean): string {
  const silent = formatDuration((clock.now - clock.heardAt) / 1000)
  const expected = `expected every ${formatDuration(clock.period)}, with ${formatDuration(clock.grace)} to spare`
  return everHeard ? `No ping for ${silent} (${expected})` : `No ping yet, ${silent} since the monitor was set up (${expected})`
}
