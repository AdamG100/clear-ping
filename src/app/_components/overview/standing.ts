import type { Target } from '@/types/probe'
import { monitorState } from '@/lib/targets/monitor-state'

/**
 * A closed-port check that has never had an answer cannot measure its server
 * (see the sidebar), so it counts as not measured yet, never as down.
 */
export const asMeasured = (target: Target): Target => (target.neverAnswered ? { ...target, isOnline: undefined } : target)

/** Where each target stands now. Paused ones are left out of everything but their count. */
export function standing(targets: Target[]) {
  const active = targets.filter(target => target.status !== 'paused')
  return {
    active,
    paused: targets.length - active.length,
    // Its probe agent being down says nothing of the target: those are held apart.
    onHold: active.filter(target => target.onHold),
    down: active.filter(target => !target.onHold && target.isOnline === false),
    lossy: active.filter(target => !target.onHold && target.isOnline === true && monitorState(target) === 'degraded'),
    answering: active.filter(target => !target.onHold && target.isOnline === true),
  }
}

export type Standing = ReturnType<typeof standing>
