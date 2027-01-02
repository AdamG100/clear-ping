import { Badge, type BadgeTone } from '@/components/arc/badge/badge'
import { Tooltip } from '@/components/arc/tooltip/tooltip'
import type { Target } from '@/types/probe'
import { monitorState, stateWord, type MonitorState } from '@/lib/targets/monitor-state'
import { describeMinorityLoss } from '@/lib/targets/sustained-loss'

export const STATE_PILL: Record<MonitorState, { label: string; tone: BadgeTone }> = {
  up: { label: 'Up', tone: 'success' },
  down: { label: 'Down', tone: 'danger' },
  degraded: { label: 'Degraded', tone: 'warning' },
  paused: { label: 'Paused', tone: 'neutral' },
  hold: { label: 'On hold', tone: 'warning' },
  pending: { label: 'Pending', tone: 'neutral' },
}

/** A status as a pill: the one look every status has, on the Monitors page and the Overview. */
export function Pill({ label, tone }: { label: string; tone: BadgeTone }) {
  return <Badge size="sm" tone={tone} icon={<span className="size-1.5 rounded-full bg-current" />}>{label}</Badge>
}

/** What a closed-port check that has never had an answer says in place of a status. */
export const NEVER_ANSWERED =
  'No answer yet: this server does not answer the closed-port check, so it cannot be measured this way'

/** A monitor's state as a pill, with the reason for it where the word alone does not give one. */
export function StatusPill({ target }: { target: Target }) {
  const state = monitorState(target)
  const pill = target.deleting ? { label: 'Deleting', tone: 'neutral' as const } : STATE_PILL[state]
  const why =
    state === 'hold'
      ? target.onHold
      : target.neverAnswered && state === 'pending'
        ? NEVER_ANSWERED
        : state === 'pending'
          ? 'Waiting for the first reading'
          : (state === 'up' ? describeMinorityLoss(target.sustainedLoss) : null) ?? target.statusNote
  const badge = <Pill label={(target.deleting ? null : stateWord(target)) ?? pill.label} tone={pill.tone} />
  return why ? <Tooltip content={why}><span className="flex">{badge}</span></Tooltip> : badge
}
