import type { Target } from '@/types/probe'
import { SOON_DAYS } from './expiry'
import { tellsExpiry } from './kinds'
import { countStates, monitorState } from './monitor-state'

/**
 * What is wrong in a group, for its row on the Monitors page: one status for
 * everything in it and in the groups inside it, and nothing at all while it is
 * well. Pure, so the browser runs it.
 */

type Member = Pick<
  Target,
  'id' | 'name' | 'probeType' | 'status' | 'onHold' | 'neverAnswered' | 'isOnline' | 'sustainedLoss' | 'expiry'
>

export interface GroupTrouble {
  /** The worst of it: "2 down", "1 expiring". */
  label: string
  tone: 'warning' | 'danger'
  /** All there is to say, where the label is only part of it: "2 down, 1 expiring, 9 up". */
  detail: string | null
}

const isSoon = (target: Member) => monitorState(target) === 'up' && (target.expiry?.daysLeft ?? Infinity) < SOON_DAYS

/** The worst thing in a group, or null when nothing in it is wrong: a paused or new monitor is not trouble. */
export function groupTrouble(members: readonly Member[]): GroupTrouble | null {
  const counts = countStates([...members])
  const expiring = members.filter(isSoon).length
  // One that is about to run out still works, so it is told apart from the rest that are up.
  const wrong = [
    { count: counts.down, word: 'down' },
    { count: counts.degraded, word: 'degraded' },
    { count: counts.hold, word: 'on hold' },
    { count: expiring, word: 'expiring' },
  ].filter(part => part.count > 0)
  if (wrong.length === 0) return null

  const rest = [
    { count: counts.up - expiring, word: 'up' },
    { count: counts.pending, word: 'pending' },
    { count: counts.paused, word: 'paused' },
  ].filter(part => part.count > 0)
  const said = [...wrong, ...rest].map(part => `${part.count} ${part.word}`)
  return { label: said[0], tone: counts.down > 0 ? 'danger' : 'warning', detail: said.length > 1 ? said.join(', ') : null }
}

/** Whether any domain or certificate needs looking at: it is failing, or runs out soon. */
export function expiryNeedsAttention(members: readonly Member[]): boolean {
  return members.some(target => tellsExpiry(target) && (monitorState(target) === 'down' || isSoon(target)))
}
