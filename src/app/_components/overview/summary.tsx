import type { ReactNode } from 'react'
import { CircleAlert, CircleCheck, CircleX, Hourglass, type LucideIcon } from 'lucide-react'
import type { ProbeAgentSummary } from '@/types/probe-agent'
import { LOSS_READINGS_IN_A_ROW } from '@/lib/targets/sustained-loss'
import { cn } from '@/lib/utils'
import { PANEL, PANEL_INSET } from './panel'
import { ICON, nameList, plural } from './text'
import type { Standing } from './standing'

type Tone = 'success' | 'warning' | 'danger' | 'neutral'

const TONE: Record<Tone, { icon: LucideIcon; tile: string }> = {
  success: { icon: CircleCheck, tile: 'bg-success/15 text-success' },
  warning: { icon: CircleAlert, tile: 'bg-warning/15 text-warning' },
  danger: { icon: CircleX, tile: 'bg-destructive/15 text-destructive' },
  neutral: { icon: Hourglass, tile: 'bg-muted text-muted-foreground' },
}

/** What is true now, in one line and a sentence under it: the answer to "is everything OK". */
function headline(now: Standing, agentsDown: ProbeAgentSummary[]): { tone: Tone; title: string; detail: string } {
  const they = (count: number) => (count === 1 ? 'it' : 'them')
  if (now.down.length > 0) {
    return {
      tone: 'danger',
      title: `${now.down.length} not answering`,
      detail: `Every probe to ${they(now.down.length)} is going unanswered. Open one below to see why.`,
    }
  }
  if (agentsDown.length > 0) {
    const held = now.onHold.length
    return {
      tone: 'warning',
      title: `${plural(agentsDown.length, 'probe agent')} cannot be reached`,
      detail:
        `No readings are coming from ${nameList(agentsDown.map(agent => agent.name))}` +
        (held > 0 ? `, so ${plural(held, 'monitor')} measured only from there ${held === 1 ? 'is' : 'are'} on hold.` : '.'),
    }
  }
  if (now.lossy.length > 0) {
    return {
      tone: 'warning',
      title: `All answering, ${now.lossy.length} losing packets`,
      detail: `${now.lossy.length === 1 ? 'It' : 'They'} lost packets, queries or requests in each of the last ${LOSS_READINGS_IN_A_ROW} readings, from most of the probes measuring ${they(now.lossy.length)}.`,
    }
  }
  if (now.answering.length === 0) {
    return { tone: 'neutral', title: 'Waiting for the first readings', detail: 'New monitors are measured straight away, so this fills in within a minute.' }
  }
  return {
    tone: 'success',
    title: now.answering.length === 1 ? '1 monitor answering' : `All ${now.answering.length} monitors answering`,
    detail: `${now.answering.length === 1 ? 'It' : 'Each'} answered its latest reading.`,
  }
}

export interface Figure {
  label: string
  value: number
  context: ReactNode
  /** Reads as a problem while it is above nothing. */
  bad?: boolean
}

/**
 * The state of everything in one panel: the verdict first, then the four
 * figures under it, ruled apart. Two by two on a phone, one row when wide.
 */
export function Summary({ now, agentsDown, figures }: { now: Standing; agentsDown: ProbeAgentSummary[]; figures: Figure[] }) {
  const { tone, title, detail } = headline(now, agentsDown)
  const { icon: Icon, tile } = TONE[tone]
  return (
    <section className={PANEL} aria-label="Status">
      <div className={cn(PANEL_INSET, 'flex items-center gap-3 py-3 @3xl/main:py-4')} role={tone === 'danger' || tone === 'warning' ? 'status' : undefined}>
        <span className={cn('flex size-9 shrink-0 items-center justify-center rounded-xl', tile)}>
          <Icon {...ICON} />
        </span>
        <div className="min-w-0">
          <p className="text-sm font-medium text-foreground">{title}</p>
          <p className="text-sm text-muted-foreground">{detail}</p>
        </div>
      </div>
      <dl className="grid grid-cols-2 border-t border-border @4xl/main:grid-cols-4">
        {figures.map((figure, index) => (
          <div
            key={figure.label}
            className={cn(
              'min-w-0 px-3 py-3 @3xl/main:px-4',
              // Ruled apart: a line between the two columns, and under the first row on a phone.
              index % 2 === 1 && 'border-l border-border',
              index >= 2 && 'border-t border-border @4xl/main:border-t-0',
              index > 0 && '@4xl/main:border-l'
            )}
          >
            <dt className="text-xs text-muted-foreground">{figure.label}</dt>
            <dd className={cn('mt-1 text-xl font-medium tabular-nums', figure.bad && figure.value > 0 ? 'text-destructive' : 'text-foreground')}>
              {figure.value}
            </dd>
            <dd className="mt-0.5 truncate text-xs text-muted-foreground">{figure.context}</dd>
          </div>
        ))}
      </dl>
    </section>
  )
}
