'use client'

import { useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import { Badge } from '@/components/arc/badge/badge'
import { Button } from '@/components/arc/button/button'
import SegmentedControl from '@/components/arc/segmented-control/segmented-control'
import { Accordion } from '@/components/arc/accordion/accordion'
import { cn } from '@/lib/utils'
import type { ProbeReading } from '@/types/probe'
import type { ProbeId, ProbeSummary } from '@/types/probe-agent'
import { useMask } from '../privacy/use-privacy'
import { ago } from '../settings/probe-agent-details'
import { PROBE_AGENT_EXPOSURE, PROBE_AGENT_STATE } from '../settings/probe-agent-labels'

/** The value that stands for every probe at once, drawn against each other. */
export const COMPARE_PROBES = 'compare'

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
 * line ("Probes · 16 · 13 online · 3 offline · Showing: Compare all") and opened
 * into a card for each probe with its newest reading. It is the one place to
 * choose what the page shows: every probe at once, or one probe's readings.
 */
export function ProbePanel({
  probes,
  readings,
  lossLabel = 'loss',
  probeDetail,
  selected,
  onSelect,
  onIntent,
  className,
}: {
  probes: ProbeSummary[]
  /** Each probe's newest reading of this monitor, where it has one. */
  readings?: Record<ProbeId, ProbeReading | undefined>
  /** What loss is called for this kind of monitor, lower case: "packet loss", "failed requests". */
  lossLabel?: string
  /** Optional line per probe card when no single-monitor readings are shown (e.g. a group's monitor count). */
  probeDetail?: (probe: ProbeSummary) => string
  /** The probe in view, or null while they are compared. */
  selected: ProbeId | null
  /** A probe's id, or COMPARE_PROBES. */
  onSelect: (view: ProbeId) => void
  /** The pointer or focus reached a probe's card: a moment to start loading its readings. */
  onIntent?: (probe: ProbeId) => void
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

  const single = probes.length === 1
  const shown = selected ? probes.find(probe => probe.id === selected) : undefined
  const showing = shown ? shown.name : 'Compare all'
  // Switching to "One probe" from the comparison goes to a working probe first.
  const firstOne = (ordered.find(probe => probe.state === 'online') ?? ordered[0])?.id

  const summary = (
    <span className={cn('flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1', shown && !single && 'pr-28')}>
      <span>Probes</span>
      <Badge size="sm">{probes.length}</Badge>
      {online > 0 && <Badge size="sm" tone="success">{online} online</Badge>}
      {offline > 0 && <Badge size="sm" tone="danger">{offline} offline</Badge>}
      <span className="min-w-0 font-normal text-muted-foreground wrap-anywhere">Showing: <span className="font-medium text-foreground">{mask.text(showing)}</span></span>
    </span>
  )

  const cards = (
    <div className="space-y-3 pb-1">
    {!single && (
      <SegmentedControl
        label="Probe view"
        value={shown ? 'one' : COMPARE_PROBES}
        onValueChange={value => {
          if (value === COMPARE_PROBES) onSelect(COMPARE_PROBES)
          else if (!shown && firstOne) onSelect(firstOne)
        }}
        options={[
          { value: COMPARE_PROBES, label: 'Compare all' },
          { value: 'one', label: 'One probe' },
        ]}
      />
    )}
    <p className="text-xs text-muted-foreground">
      {single
        ? `Readings taken from ${mask.text(shown?.name ?? probes[0]?.name ?? '')}.`
        : shown
          ? `Readings taken from ${mask.text(shown.name)} only. Pick another probe below.`
          : readings
            ? 'Every probe at once. Pick a probe below for its full readings.'
            : 'Every probe at once. Pick a probe below to filter to its readings.'}
    </p>
    <ul className="grid grid-cols-1 gap-2 py-1 min-[28rem]:grid-cols-2 @2xl/main:grid-cols-3 @5xl/main:grid-cols-4" aria-label="Probes">
      {ordered.map(probe => {
        const state = PROBE_AGENT_STATE[probe.state]
        const reading = readings?.[probe.id]
        const isSelected = selected === probe.id
        const host = probe.local ? 'Runs with the dashboard, so it is always on' : mask.address(probe.hostname ?? probe.address ?? '')
        return (
          <li key={probe.id} className="min-w-0">
            <button
              type="button"
              disabled={single}
              aria-pressed={isSelected}
              onClick={() => onSelect(probe.id)}
              onPointerEnter={() => onIntent?.(probe.id)}
              onFocus={() => onIntent?.(probe.id)}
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
                <span className="truncate">{mask.text(probe.name)}</span>
                {(probe.local || probe.exposure) && (
                  <Badge size="sm" className="ml-auto shrink-0">{probe.local ? 'This machine' : PROBE_AGENT_EXPOSURE[probe.exposure!].label}</Badge>
                )}
              </span>
              <span className={cn('font-medium', state.tone === 'success' ? 'text-success' : state.tone === 'danger' ? 'text-destructive' : 'text-warning')}>
                {probe.local ? 'Local probe' : state.label}
                {probe.local && <span> · {state.label.toLowerCase()}</span>}
                {!probe.local && probe.state !== 'online' && ` · ${probe.lastSeenAt ? `seen ${ago(probe.lastSeenAt, now).toLowerCase()}` : 'never seen'}`}
              </span>
              <span className="text-foreground">
                {probeDetail
                  ? probeDetail(probe)
                  : reading
                    ? reading.success
                      ? reading.latency === null ? 'Reading received' : `${Number(reading.latency.toFixed(1))} ms · ${Math.round(reading.packetLoss)}% ${lossLabel}`
                      : `No reply · ${Math.round(reading.packetLoss)}% ${lossLabel}`
                    : <span className="text-muted-foreground">No reading yet</span>}
              </span>
              {isSelected && <span className="sr-only">In view below</span>}
            </button>
          </li>
        )
      })}
    </ul>
    </div>
  )

  return (
    <div className={cn('overflow-hidden rounded-xl border border-border bg-card px-4', className)}>
      {/* The accordion draws a line above and below itself; the card's own border replaces them. */}
      <p className="sr-only" role="status" aria-live="polite">Showing {mask.text(showing)}</p>
      <div className="relative -my-px">
        {shown && !single && (
          // Beside the trigger, not inside it: a button cannot hold a button.
          <div className="absolute right-9 top-0 z-10 flex h-[var(--control-height-lg)] items-center">
            <Button variant="secondary" size="sm" onClick={() => onSelect(COMPARE_PROBES)}>Compare all</Button>
          </div>
        )}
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
