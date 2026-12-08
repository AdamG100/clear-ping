'use client'

import { memo } from 'react'
import { MapPin, Server } from 'lucide-react'
import type { BadgeTone } from '@/components/arc/badge/badge'
import type { Target } from '@/types/probe'
import { LOCAL_PROBE, type ProbeAgentSummary } from '@/types/probe-agent'
import type { OverviewReport } from '@/types/overview'
import { probeIdsOf } from '@/lib/targets/probes'
import { countStates } from '@/lib/targets/monitor-state'
import { inDisplayZone } from '@/lib/time-zone'
import { cn } from '@/lib/utils'
import { PROBE_AGENT_STATE } from '../settings/probe-agent-labels'
import { Pill } from '../monitors/status-pill'
import { Masked } from '../privacy/masked'
import { COLUMN_TITLE, PANEL, PANEL_INSET, PANEL_ROW, PanelHeader } from './panel'
import { ICON, plural } from './text'

/** Probe, state, the monitors it measures, and its day: the Groups table's columns, for places readings come from. */
const PROBE_GRID =
  'grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 @2xl/main:grid-cols-[minmax(0,1fr)_8.5rem_minmax(0,1fr)_minmax(0,12rem)]'

interface ProbeLine {
  id: string
  name: string
  local: boolean
  /** Its host name and address, for a probe agent. */
  where: string
  state: { label: string; tone: BadgeTone } | null
  monitors: string
  day: string
}

/** "12 monitors, 11 up, 1 down": how many, then the bad news first. */
function describeMonitors(members: Target[]): string {
  if (members.length === 0) return 'No monitors'
  const counts = countStates(members)
  const parts = [
    counts.down > 0 && `${counts.down} down`,
    counts.degraded > 0 && `${counts.degraded} degraded`,
    counts.hold > 0 && `${counts.hold} on hold`,
    counts.up > 0 && `${counts.up} up`,
    counts.pending > 0 && `${counts.pending} pending`,
    counts.paused > 0 && `${counts.paused} paused`,
  ].filter(Boolean)
  return `${plural(members.length, 'monitor')}, ${parts.join(', ')}`
}

const ProbeRow = memo(function ProbeRow({ line, onOpen }: { line: ProbeLine; onOpen: (id: string) => void }) {
  const Icon = line.local ? Server : MapPin
  return (
    <li>
      <button
        type="button"
        onClick={() => onOpen(line.id)}
        className={cn(PANEL_ROW, PROBE_GRID, 'w-full cursor-pointer text-left')}
        aria-label={`${line.name}: show its monitors`}
      >
        <span className="flex min-w-0 items-center gap-2.5">
          <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-primary/15 text-primary">
            <Icon {...ICON} />
          </span>
          <span className="min-w-0">
            <span className="block truncate text-sm font-medium text-foreground">{line.name}</span>
            <span className="block truncate font-mono text-[11px] text-muted-foreground">
              {line.where ? <Masked text value={line.where} /> : <span className="font-sans text-xs">{line.local ? 'This machine' : ''}</span>}
            </span>
            <span className="block truncate text-xs text-muted-foreground @2xl/main:hidden">{line.monitors}</span>
          </span>
        </span>
        <span className="flex">{line.state ? <Pill label={line.state.label} tone={line.state.tone} /> : null}</span>
        <span className="hidden truncate text-sm tabular-nums text-foreground @2xl/main:block">{line.monitors}</span>
        <span className="hidden truncate text-sm text-muted-foreground @2xl/main:block">{line.day}</span>
      </button>
    </li>
  )
})

/**
 * This server and each probe agent, one row each. Only where there are probe
 * agents: with none, every reading is the local probe's and there is nothing
 * to tell apart.
 */
export function Probes({
  targets,
  probeAgents,
  localProbeName,
  report,
  onShowTargetsFrom,
}: {
  targets: Target[]
  probeAgents: ProbeAgentSummary[]
  localProbeName: string
  report: OverviewReport | null
  onShowTargetsFrom: (from: string) => void
}) {
  if (probeAgents.length === 0) return null

  const lines: ProbeLine[] = [
    {
      id: 'local',
      name: localProbeName,
      local: true,
      where: '',
      state: null,
      monitors: describeMonitors(targets.filter(target => probeIdsOf(target).includes(LOCAL_PROBE))),
      day: '',
    },
    ...probeAgents.map(agent => {
      const outages = report?.probeAgentOutages[agent.id] ?? []
      const down = agent.state !== 'online' && agent.state !== 'unpaired'
      return {
        id: agent.id,
        name: agent.name,
        local: false,
        where: [agent.hostname, agent.address].filter(Boolean).join(' · '),
        state: PROBE_AGENT_STATE[agent.state],
        monitors: describeMonitors(targets.filter(target => probeIdsOf(target).includes(agent.id))),
        day:
          down && agent.lastSeenAt
            ? `Last seen ${new Date(agent.lastSeenAt).toLocaleString(undefined, inDisplayZone({ dateStyle: 'short', timeStyle: 'short' }))}`
            : outages.length === 0
              ? 'Reachable all day'
              : `${plural(outages.length, 'outage')} in the last 24 hours`,
      }
    }),
  ]

  return (
    <section className={PANEL} aria-labelledby="overview-probes">
      <PanelHeader id="overview-probes" title="Probes" note="Where readings are taken from." />
      <div className={cn(PANEL_INSET, PROBE_GRID, COLUMN_TITLE, 'hidden border-t border-border bg-muted/40 py-2 @2xl/main:grid')} aria-hidden="true">
        <span>Probe</span>
        <span>Status</span>
        <span>Monitors</span>
        <span>Last 24 hours</span>
      </div>
      <ul>
        {lines.map(line => (
          <ProbeRow key={line.id} line={line} onOpen={onShowTargetsFrom} />
        ))}
      </ul>
    </section>
  )
}
