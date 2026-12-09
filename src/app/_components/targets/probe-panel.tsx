'use client'

import { useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import { Badge } from '@/components/arc/badge/badge'
import { Accordion } from '@/components/arc/accordion/accordion'
import { cn } from '@/lib/utils'
import type { ProbeReading } from '@/types/probe'
import type { ProbeId, ProbeSummary } from '@/types/probe-agent'
import { useMask } from '../privacy/use-privacy'
import { ago } from '../settings/probe-agent-details'
import { PROBE_AGENT_STATE } from '../settings/probe-agent-labels'

const OPEN_KEY = 'probePanelOpen'

function dotClass(probe: ProbeSummary): string {
  if (probe.state === 'online') return 'bg-success'
  return PROBE_AGENT_STATE[probe.state].tone === 'danger' ? 'bg-destructive' : 'bg-warning'
}

/** The open/closed choice, kept per viewer. Unreadable storage means closed. */
function readOpen(): boolean {
  try {
    return localStorage.getItem(OPEN_KEY) === '1'
  } catch {
    return false
  }
}

/** Nothing here changes from outside the page, so there is nothing to subscribe to. */
const noSubscription = () => () => {}

function useNow(): number {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const interval = setInterval(() => setNow(Date.now()), 30_000)
    return () => clearInterval(interval)
  }, [])
  return now
}

/**
 * Where a monitor measured from several probes is read from, folded to one
 * line ("Probes · 16 · 13 online · 3 offline") and opened into a card for each
 * probe with its newest reading. A card picks that probe in the switch below.
 */
export function ProbePanel({
  probes,
  readings,
  lossLabel,
  selected,
  onSelect,
  className,
}: {
  probes: ProbeSummary[]
  /** Each probe's newest reading of this monitor, where it has one. */
  readings: Record<ProbeId, ProbeReading | undefined>
  /** What loss is called for this kind of monitor, lower case: "packet loss", "failed requests". */
  lossLabel: string
  /** The probe in view, or null while they are compared. */
  selected: ProbeId | null
  onSelect: (probe: ProbeId) => void
  className?: string
}) {
  const mask = useMask()
  const now = useNow()
  // Closed until the stored choice is read, so server and browser agree.
  const stored = useSyncExternalStore(noSubscription, readOpen, () => null)

  const ordered = useMemo(
    () =>
      [...probes].sort((a, b) => Number(a.state === 'online') - Number(b.state === 'online') || a.name.localeCompare(b.name)),
    [probes]
  )
  const offline = probes.filter(probe => probe.state !== 'online').length
  const online = probes.length - offline

  const summary = (
    <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
      <span>Probes</span>
      <Badge size="sm">{probes.length}</Badge>
      {online > 0 && <Badge size="sm" tone="success">{online} online</Badge>}
      {offline > 0 && <Badge size="sm" tone="danger">{offline} offline</Badge>}
    </span>
  )

  const cards = (
    <ul className="grid grid-cols-1 gap-2 py-1 min-[28rem]:grid-cols-2 @2xl/main:grid-cols-3 @5xl/main:grid-cols-4" aria-label="Probes">
      {ordered.map(probe => {
        const state = PROBE_AGENT_STATE[probe.state]
        const reading = readings[probe.id]
        const isSelected = selected === probe.id
        const host = probe.local ? 'Runs with the dashboard, so it is always on' : mask.address(probe.hostname ?? probe.address ?? '')
        return (
          <li key={probe.id} className="min-w-0">
            <button
              type="button"
              aria-pressed={isSelected}
              onClick={() => onSelect(probe.id)}
              title={host}
              className={cn(
                'flex h-full w-full min-w-0 flex-col gap-1 rounded-lg border px-3 py-2 text-left text-xs text-muted-foreground transition-colors',
                isSelected
                  ? 'border-primary bg-[var(--accent-subtle)]'
                  : 'border-border-strong bg-[var(--surface-muted)] hover:border-primary/60 hover:bg-[var(--surface-muted)]'
              )}
            >
              <span className="flex min-w-0 items-center gap-1.5 text-sm font-medium text-foreground">
                <span className={cn('h-1.5 w-1.5 shrink-0 rounded-full', dotClass(probe))} aria-hidden />
                <span className="truncate">{probe.name}</span>
              </span>
              <span className={cn('font-medium', state.tone === 'success' ? 'text-success' : state.tone === 'danger' ? 'text-destructive' : 'text-warning')}>
                {probe.local ? 'Local probe' : state.label}
                {probe.local && <span> · {state.label.toLowerCase()}</span>}
                {!probe.local && probe.state !== 'online' && ` · ${probe.lastSeenAt ? `seen ${ago(probe.lastSeenAt, now).toLowerCase()}` : 'never seen'}`}
              </span>
              <span className="text-foreground">
                {reading
                  ? reading.success && reading.latency !== null
                    ? `${Math.round(reading.latency)} ms · ${Math.round(reading.packetLoss)}% ${lossLabel}`
                    : `No reply · ${Math.round(reading.packetLoss)}% ${lossLabel}`
                  : <span className="text-muted-foreground">No reading yet</span>}
              </span>
              {isSelected && <span className="sr-only">In view below</span>}
            </button>
          </li>
        )
      })}
    </ul>
  )

  return (
    <div className={cn('overflow-hidden rounded-xl border border-border bg-card px-4', className)}>
      {/* The accordion draws a line above and below itself; the card's own border replaces them. */}
      <div className="-my-px">
      {stored === null ? (
        // A line of the same height holds the place until the stored choice is known.
        <div className="py-3 text-sm font-medium text-foreground">{summary}</div>
      ) : (
        <Accordion
          // Remounts once, when the stored choice arrives.
          key={String(stored)}
          defaultOpen={stored ? 0 : -1}
          onOpenChange={open => {
            try {
              localStorage.setItem(OPEN_KEY, open === null ? '0' : '1')
            } catch {
              // Not remembered: it still opens and closes.
            }
          }}
          items={[{ title: summary, content: cards }]}
        />
      )}
      </div>
    </div>
  )
}
