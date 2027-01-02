import type { Target } from '@/types/probe'
import { SOON_DAYS } from './expiry'
import { tellsExpiry } from './kinds'
import { countStates, monitorState } from './monitor-state'

/**
 * How a group stands as a whole, for its row on the Monitors page: one status
 * for everything in it and in the groups inside it, the day's uptime, and what
 * in it runs out first. Pure, so the browser runs it.
 */

type Member = Pick<
  Target,
  'id' | 'name' | 'probeType' | 'status' | 'onHold' | 'neverAnswered' | 'isOnline' | 'sustainedLoss' | 'expiry'
>

export interface GroupStanding {
  /** "All up", "2 down", "1 expiring": the worst of what is in it. Null for a group with nothing in it. */
  label: string | null
  tone: 'success' | 'warning' | 'danger' | 'neutral'
  /** Everything there is to say, where the label is only part of it: "2 down, 1 expiring, 9 up". */
  detail: string | null
}

const isSoon = (target: Member) => monitorState(target) === 'up' && (target.expiry?.daysLeft ?? Infinity) < SOON_DAYS

export function groupStanding(members: readonly Member[]): GroupStanding {
  const counts = countStates([...members])
  const expiring = members.filter(isSoon).length
  // Worst first. One that is about to run out still works, so it is told apart from the rest that are up.
  const parts = [
    { count: counts.down, word: 'down', tone: 'danger' },
    { count: counts.degraded, word: 'degraded', tone: 'warning' },
    { count: counts.hold, word: 'on hold', tone: 'warning' },
    { count: expiring, word: 'expiring', tone: 'warning' },
    { count: counts.up - expiring, word: 'up', tone: 'success' },
    { count: counts.pending, word: 'pending', tone: 'neutral' },
    { count: counts.paused, word: 'paused', tone: 'neutral' },
  ].filter(part => part.count > 0) as { count: number; word: string; tone: GroupStanding['tone'] }[]

  const worst = parts[0]
  if (!worst) return { label: null, tone: 'neutral', detail: null }
  const all = parts.length === 1 && (worst.tone === 'success' || worst.tone === 'neutral')
  return {
    label: all ? `All ${worst.word}` : `${worst.count} ${worst.word}`,
    tone: worst.tone,
    detail: parts.length > 1 ? parts.map(part => `${part.count} ${part.word}`).join(', ') : null,
  }
}

/** The mean uptime of a set of monitors. A lookup that was answered is not uptime, so domains and certificates are left out. */
export function groupUptime(members: readonly Pick<Target, 'id' | 'probeType'>[], uptimeOf: (id: string) => number | null | undefined): number | null {
  const known = members.filter(target => !tellsExpiry(target)).flatMap(target => uptimeOf(target.id) ?? [])
  return known.length > 0 ? known.reduce((sum, uptime) => sum + uptime, 0) / known.length : null
}

/**
 * What in a group runs out next. One that already has is in the group's status,
 * so it is only given where nothing is still to come. A paused monitor is not
 * being watched, and its days are from when it was.
 */
export function nextToExpire<T extends Member>(members: readonly T[]): T | undefined {
  const dated = members
    .filter(target => target.status !== 'paused' && target.expiry?.daysLeft !== undefined)
    .sort((a, b) => a.expiry!.daysLeft! - b.expiry!.daysLeft!)
  return dated.find(target => target.expiry!.daysLeft! >= 0) ?? dated.at(-1)
}

/** Whether any domain or certificate needs looking at: it is failing, or runs out soon. */
export function expiryNeedsAttention(members: readonly Member[]): boolean {
  return members.some(target => tellsExpiry(target) && (monitorState(target) === 'down' || isSoon(target)))
}
