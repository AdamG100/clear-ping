import type { Target } from '@/types/probe'
import { isDegraded } from '@/lib/targets/sustained-loss'

/**
 * Where a monitor stands, as one word, for the Monitors page: its status pill,
 * the filter above the table, and the count of failing monitors in the sidebar.
 *
 * - `paused`: nobody is asking it. Its last reading is from before.
 * - `hold`: not paused, but its probe agent is down, so no readings are coming.
 * - `pending`: no reading yet, or a closed-port check that has never had an
 *   answer: neither says the server is down.
 * - `down`: every probe got nothing back.
 * - `degraded`: answering, and losing packets reading after reading from most
 *   of the probes that are reporting (see sustained-loss).
 * - `up`: answering.
 */
export type MonitorState = 'up' | 'down' | 'degraded' | 'paused' | 'hold' | 'pending'

type StateInput = Pick<Target, 'status' | 'onHold' | 'neverAnswered' | 'isOnline' | 'sustainedLoss'>

export function monitorState(target: StateInput): MonitorState {
  if (target.status === 'paused') return 'paused'
  if (target.onHold) return 'hold'
  if (target.neverAnswered || target.isOnline === undefined) return 'pending'
  if (!target.isOnline) return 'down'
  return isDegraded(target.sustainedLoss) ? 'degraded' : 'up'
}

type WordedInput = StateInput & Pick<Target, 'probeType' | 'expiry' | 'lastRun'>

/**
 * "Up" and "Down" in the words of what was checked, for the kinds that do not
 * ask whether a host answers: a domain is registered or expired, a certificate
 * valid or not, a cron job on time or missed. Null where the plain word is right.
 */
export function stateWord(target: WordedInput): string | null {
  const state = monitorState(target)
  if (state !== 'up' && state !== 'down') return null
  const up = state === 'up'
  const expired = (target.expiry?.daysLeft ?? 0) < 0
  switch (target.probeType) {
    case 'domainExpiry':
      if (target.expiry?.unregistered) return 'Unregistered'
      return up ? 'Registered' : expired ? 'Expired' : null
    case 'ssl':
      // Up with an expired one is a server that presents different certificates: neither word is the whole of it.
      if (up) return expired ? null : 'Valid'
      // Down with no certificate read is a server that did not answer.
      return expired ? 'Expired' : target.expiry ? 'Invalid' : null
    case 'heartbeat':
      if (up) return 'On time'
      return target.lastRun?.event === 'fail' ? 'Failed' : 'Missed'
    default:
      return null
  }
}

/** The filter above the table. "Failing" is down or losing packets. */
export type MonitorFilter = 'all' | 'failing' | 'up' | 'paused'

export function matchesMonitorFilter(state: MonitorState, filter: MonitorFilter): boolean {
  if (filter === 'all') return true
  if (filter === 'failing') return state === 'down' || state === 'degraded'
  if (filter === 'up') return state === 'up'
  return state === 'paused'
}

/** How many are failing (down, or answering and losing packets): what the sidebar's badge counts. */
export function countFailing(targets: StateInput[]): number {
  return targets.filter(target => matchesMonitorFilter(monitorState(target), 'failing')).length
}

export interface StateCounts {
  up: number
  down: number
  degraded: number
  paused: number
  hold: number
  pending: number
}

export function countStates(targets: StateInput[]): StateCounts {
  const counts: StateCounts = { up: 0, down: 0, degraded: 0, paused: 0, hold: 0, pending: 0 }
  for (const target of targets) counts[monitorState(target)]++
  return counts
}

/** "1 down", "2 down, 1 degraded": the bad news a group has, or null when it has none. */
export function describeTrouble(counts: StateCounts): string | null {
  const parts = [counts.down > 0 && `${counts.down} down`, counts.degraded > 0 && `${counts.degraded} degraded`].filter(
    (part): part is string => !!part
  )
  return parts.length > 0 ? parts.join(', ') : null
}

/** "30s", "5m", "1h": how often a monitor is measured. */
export function formatInterval(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return '—'
  if (seconds < 60) return `${Math.round(seconds)}s`
  if (seconds < 3600) return `${Math.round(seconds / 60)}m`
  return `${Math.round((seconds / 3600) * 10) / 10}h`
}

/** How long a cron job's newest run took, for a job that says when it starts. */
export function runText(run: Target['lastRun']): string {
  if (!run || run.event === 'missed') return '—'
  return run.runMs === undefined ? 'Not timed' : `Took ${formatInterval(Math.max(1, run.runMs / 1000))}`
}

/** "just now", "12s ago", "5m ago", "3h ago", "2d ago". */
export function relativeTime(then: Date | number | undefined, now: number = Date.now()): string {
  if (then === undefined) return '—'
  const seconds = Math.max(0, Math.round((now - (then instanceof Date ? then.getTime() : then)) / 1000))
  if (seconds < 5) return 'just now'
  if (seconds < 60) return `${seconds}s ago`
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m ago`
  if (seconds < 86400) return `${Math.floor(seconds / 3600)}h ago`
  return `${Math.floor(seconds / 86400)}d ago`
}
