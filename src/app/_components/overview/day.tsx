'use client'

import { memo, useState } from 'react'
import { Check, X } from 'lucide-react'
import type { Target } from '@/types/probe'
import type { ProbeAgentSummary } from '@/types/probe-agent'
import type { IncidentKind, OverviewEvent, OverviewReport, OverviewSlice } from '@/types/overview'
import { Accordion } from '@/components/arc/accordion/accordion'
import SegmentedControl from '@/components/arc/segmented-control/segmented-control'
import { Tooltip } from '@/components/arc/tooltip/tooltip'
import { NO_DATA_COLOR, NO_REPLY_COLOR, SIGNAL_VARS } from '@/lib/charts/packet-loss-colors'
import { humanDuration } from '@/lib/reports/evidence'
import { groupLabel } from '@/lib/targets/group-path'
import { monitorState } from '@/lib/targets/monitor-state'
import { displayTimeZone, wallClock } from '@/lib/time-zone'
import { cn } from '@/lib/utils'
import { Masked } from '../privacy/masked'
import { Badge } from '@/components/arc/badge/badge'
import { NOTE_CELL, PANEL, PANEL_INSET, PanelHeader, PILL_CELL, PILL_ROW, TEXT_CELL } from './panel'
import { clock, plural } from './text'

/**
 * The day in quarters of an hour, and under it who had trouble: the whole
 * day's, or one quarter's when it is picked on the strip. Each row opens its
 * target, so a red stretch leads straight to the probe that caused it.
 */

function sliceColour(slice: OverviewSlice): string {
  if (slice.watched === 0) return NO_DATA_COLOR
  if (slice.down > 0) return NO_REPLY_COLOR
  if (slice.lossy > 0) return SIGNAL_VARS.minor
  return SIGNAL_VARS.perfect
}

function sliceNote(slice: OverviewSlice, sliceMs: number): string {
  const when = `${clock(slice.start)} to ${clock(slice.start + sliceMs)}`
  if (slice.watched === 0) return `${when}: nothing probed`
  const parts = [
    slice.down > 0 && `${slice.down} not answering`,
    slice.lossy > 0 && `${slice.lossy} losing packets`,
  ].filter(Boolean)
  return `${when}: ${parts.length > 0 ? parts.join(', ') : `all ${slice.watched} answering`}`
}

/** One target's trouble over a stretch of the day, from the events it was in. */
interface Problem {
  targetId: string
  label: string
  /** The worse of what happened to it: an outage outranks loss. */
  kind: IncidentKind
  spells: number
  totalMs: number
  ongoing: boolean
  /** What its spells still going on are: an outage outranks loss. Null when none is. */
  ongoingKind: IncidentKind | null
  /** When its latest spell began. */
  latest: number
  reasons: string[]
  /** Its latest spell, for where the fault lay and who went with it. */
  event: OverviewEvent
}

/** Every target that went wrong between `from` and `to`, the ones still wrong first, then the longest. */
function problemsBetween(report: OverviewReport, from: number, to: number, targetsById: Map<string, Target>): Problem[] {
  const byTarget = new Map<string, Problem>()
  for (const event of report.events) {
    if ((event.end ?? report.end) <= from || event.start >= to) continue
    for (const each of event.targets) {
      if (!targetsById.has(each.targetId)) continue
      const was = byTarget.get(each.targetId)
      const problem: Problem =
        was ?? { targetId: each.targetId, label: each.label, kind: each.kind, spells: 0, totalMs: 0, ongoing: false, ongoingKind: null, latest: 0, reasons: [], event }
      problem.spells++
      problem.totalMs += event.durationMs
      problem.ongoing ||= event.ongoing
      if (event.ongoing && problem.ongoingKind !== 'outage') problem.ongoingKind = each.kind
      if (event.start >= problem.latest) {
        problem.latest = event.start
        problem.event = event
      }
      if (each.kind === 'outage') problem.kind = 'outage'
      for (const reason of each.reasons) if (!problem.reasons.includes(reason)) problem.reasons.push(reason)
      byTarget.set(each.targetId, problem)
    }
  }
  return [...byTarget.values()].sort(
    (a, b) => Number(b.ongoing) - Number(a.ongoing) || Number(b.kind === 'outage') - Number(a.kind === 'outage') || b.totalMs - a.totalMs
  )
}

/** Where a spell's fault lay, from what else was probed from the same place at the time. */
function scopeNote(event: OverviewEvent, fromAgent: string | undefined, localProbeName: string): string | null {
  const others = event.targets.length - 1
  const from = fromAgent ?? localProbeName
  switch (event.scope) {
    case 'local':
      return `Likely ${fromAgent ? `${fromAgent}'s` : 'your'} own network: something inside it went down too`
    case 'single':
      return `Only this monitor: everything else measured by ${from} kept answering`
    case 'beyond':
      return `Out on the internet: ${others > 0 ? `${plural(others, 'other monitor')} went too, ` : ''}while your own network kept answering`
    case 'unclear':
      return others > 0 ? `Along with ${plural(others, 'other monitor')} measured by ${from}` : null
  }
}

type Show = 'all' | IncidentKind

/** What was left out of the list for being one probe's own trouble. */
const fewProbesNote = (spells: number) =>
  `${plural(spells, 'spell')} seen from fewer than half of a monitor's probes ${spells === 1 ? 'is' : 'are'} left out: that probe's own trouble, not the monitor's.`

/** Problems listed in view: the rest fold into a "more" panel below them. Sorted, so these are the ones going on now and the longest outages. */
const PROBLEM_ROWS = 2

/**
 * Where a row stands. The day is read again only every so often, so a spell
 * it still has going on can already be over by the monitor's latest reading:
 * then it is recovering, said as such, until the day is read again and has it
 * ended.
 */
type RowStatus = 'down' | 'degraded' | 'recovering' | 'recovered'

const ROW_PILL: Record<RowStatus, { label: string; tone: 'danger' | 'warning' | 'neutral' | 'success'; note?: string }> = {
  down: { label: 'Down', tone: 'danger' },
  degraded: { label: 'Degraded', tone: 'warning' },
  recovering: { label: 'Recovering', tone: 'neutral', note: 'Answering again: confirming it has recovered' },
  recovered: { label: 'Recovered', tone: 'success' },
}

/** The dot on a pill: still, pulsing while it is being confirmed, and a tick once it has recovered. */
function statusIcon(status: RowStatus) {
  if (status === 'recovered') return <Check size={10} strokeWidth={3} />
  if (status === 'recovering') return <span className="size-1.5 animate-ping rounded-full bg-current motion-reduce:animate-none" />
  return <span className="size-1.5 rounded-full bg-current" />
}

interface ProblemRowProps {
  /** A monitor's id, or a probe agent's: what `onOpen` is given. */
  id: string
  name: string
  /** A monitor's name is hidden where addresses are; a probe agent's is not. */
  masked: boolean
  /** The group a monitor sits in, said quietly beside its name. */
  group?: string
  status: RowStatus
  reason: string
  /** Where the fault lay, said on the pill. */
  scope: string | null
  totalMs: number
  spells: number
  latest: number
  onOpen: (id: string) => void
}

/** One monitor or probe agent that had trouble, as a row: its status, what went wrong, and for how long. */
const ProblemRow = memo(function ProblemRow({ id, name, masked, group, status, reason, scope, totalMs, spells, latest, onOpen }: ProblemRowProps) {
  const pill = ROW_PILL[status]
  // The badge springs between its words and crossfades its icon, so a row going from down to recovered is seen to.
  const badge = <Badge size="sm" tone={pill.tone} icon={statusIcon(status)}>{pill.label}</Badge>
  const tip = [pill.note, scope].filter(Boolean).join('. ')
  const ongoing = status === 'down' || status === 'degraded'
  return (
    <button type="button" onClick={() => onOpen(id)} className={PILL_ROW}>
      <span className={PILL_CELL}>{tip ? <Tooltip content={tip}><span className="flex">{badge}</span></Tooltip> : badge}</span>
      <span className={TEXT_CELL}>
        <span className="flex min-w-0 items-baseline gap-2">
          <span className="truncate text-sm font-medium text-foreground">{masked ? <Masked text value={name} /> : name}</span>
          {group && <span className="max-w-[40%] shrink-0 truncate text-xs text-muted-foreground" title={groupLabel(group)}>{groupLabel(group)}</span>}
        </span>
        <span className="block truncate text-xs text-muted-foreground">{reason}</span>
      </span>
      <span className={cn(NOTE_CELL, 'tabular-nums')}>
        <span className="block text-sm text-foreground">
          {humanDuration(totalMs)}
          {spells > 1 ? `, ${spells} times` : ''}
        </span>
        <span className="block text-xs text-muted-foreground">
          {ongoing ? `since ${clock(latest)}` : status === 'recovering' ? 'answering again' : `last at ${clock(latest)}`}
        </span>
      </span>
    </button>
  )
})

export function Day({
  report,
  targetsById,
  probeAgents,
  localProbeName,
  onSelectTarget,
  onShowTargetsFrom,
}: {
  report: OverviewReport
  targetsById: Map<string, Target>
  probeAgents: ProbeAgentSummary[]
  localProbeName: string
  onSelectTarget: (id: string) => void
  onShowTargetsFrom: (from: string) => void
}) {
  const { slices, sliceMs } = report
  const [picked, setPicked] = useState<number | null>(null)
  const [show, setShow] = useState<Show>('all')

  const troubled = slices.filter(slice => slice.down > 0).length
  // "All day" only of a day that was watched all through.
  const watched = slices.filter(slice => slice.watched > 0).length
  const quiet = watched === slices.length ? 'Every monitor answered all day' : 'Every monitor answered whenever it was measured'
  // A label every six hours, on the hour, on the clock times are shown by.
  const zone = displayTimeZone()
  const ticks = slices
    .map((slice, index) => ({ slice, index }))
    .filter(({ slice }) => {
      const { hour, minute } = wallClock(slice.start, zone)
      return minute === 0 && hour % 6 === 0
    })

  const slice = picked !== null ? slices.find(each => each.start === picked) : undefined
  const from = slice ? slice.start : report.start
  const to = slice ? slice.start + sliceMs : report.end + 1
  const problems = problemsBetween(report, from, to, targetsById)
  const agentName = (id: string | null) => (id ? probeAgents.find(agent => agent.id === id)?.name ?? 'a removed probe agent' : undefined)
  // A probe agent that could not be reached took no readings: its own row, as nothing else says so.
  const agentsOut = Object.entries(report.probeAgentOutages)
    .map(([id, outages]) => {
      const within = outages.filter(outage => (outage.end ?? report.end) > from && outage.start < to)
      return {
        id,
        name: agentName(id) ?? '',
        spells: within.length,
        totalMs: within.reduce((sum, outage) => sum + (outage.end ?? report.end) - Math.max(outage.start, report.start), 0),
        ongoing: within.some(outage => outage.end === null),
        latest: Math.max(...within.map(outage => outage.start), 0),
      }
    })
    .filter(agent => agent.spells > 0)
  const counts = {
    all: problems.length + agentsOut.length,
    outage: problems.filter(problem => problem.kind === 'outage').length + agentsOut.length,
    loss: problems.filter(problem => problem.kind === 'loss').length,
  }
  const shown = show === 'all' ? problems : problems.filter(problem => problem.kind === show)
  const agentRows = show === 'loss' ? [] : agentsOut
  const agentOnline = (id: string) => probeAgents.find(agent => agent.id === id)?.state === 'online'
  // As the day has it, unless the monitor's latest reading already says otherwise.
  const rowStatus = (problem: Problem): RowStatus => {
    if (!problem.ongoing) return 'recovered'
    const target = targetsById.get(problem.targetId)
    const now = target ? monitorState(target) : null
    if (now === 'up') return 'recovering'
    if (now === 'down') return 'down'
    if (now === 'degraded') return 'degraded'
    return problem.ongoingKind === 'outage' ? 'down' : 'degraded'
  }
  const pick = (start: number) => setPicked(was => (was === start ? null : start))

  // One list, probe agents first: the first few in view, the rest folded away below them.
  const items = [
    ...agentRows.map(agent => (
      <li key={`agent:${agent.id}`}>
        <ProblemRow
          id={agent.id}
          name={`Probe agent ${agent.name}`}
          masked={false}
          status={!agent.ongoing ? 'recovered' : agentOnline(agent.id) ? 'recovering' : 'down'}
          reason="Could not be reached, so its monitors took no readings. Open it to list them."
          scope={null}
          totalMs={agent.totalMs}
          spells={agent.spells}
          latest={agent.latest}
          onOpen={onShowTargetsFrom}
        />
      </li>
    )),
    ...shown.map(problem => (
      <li key={problem.targetId}>
        <ProblemRow
          id={problem.targetId}
          name={targetsById.get(problem.targetId)?.name ?? problem.label}
          masked
          group={targetsById.get(problem.targetId)?.group}
          status={rowStatus(problem)}
          reason={`${problem.kind === 'outage' ? 'Not answering' : 'Losing packets'}${problem.reasons.length > 0 ? `: ${problem.reasons.slice(0, 2).join('; ')}` : ''}`}
          scope={scopeNote(problem.event, agentName(problem.event.probeAgentId), localProbeName)}
          totalMs={problem.totalMs}
          spells={problem.spells}
          latest={problem.latest}
          onOpen={onSelectTarget}
        />
      </li>
    )),
  ]
  const folded = items.length - PROBLEM_ROWS

  return (
    <section className={PANEL} aria-labelledby="overview-day">
      <PanelHeader
        id="overview-day"
        title="Last 24 hours"
        note={troubled === 0 ? quiet : `Something stopped answering for ${humanDuration(troubled * sliceMs)} in all. Pick a red or amber stretch to see what.`}
      />
      <div className={cn(PANEL_INSET, 'pb-4')}>
        <div className="flex h-8 @xl/main:h-10 @xl/main:gap-px" role="group" aria-label={`The last 24 hours in quarters of an hour. ${troubled} had a monitor not answering.`}>
          {slices.map(each => {
            const trouble = each.down > 0 || each.lossy > 0
            const style = { background: sliceColour(each) }
            const dimmed = picked !== null && picked !== each.start
            const note = sliceNote(each, sliceMs)
            return (
              <Tooltip key={each.start} content={trouble ? `${note}. Click to see who.` : note}>
                {trouble ? (
                  <button
                    type="button"
                    onClick={() => pick(each.start)}
                    aria-pressed={picked === each.start}
                    aria-label={note}
                    className={cn(
                      'h-full min-w-0 flex-1 cursor-pointer transition-opacity motion-reduce:transition-none @xl/main:rounded-xs hover:opacity-80',
                      dimmed && 'opacity-35',
                      picked === each.start && 'relative z-10 outline-2 outline-offset-1 outline-foreground'
                    )}
                    style={style}
                  />
                ) : (
                  <span className={cn('h-full min-w-0 flex-1 transition-opacity motion-reduce:transition-none @xl/main:rounded-xs', dimmed && 'opacity-35')} style={style} />
                )}
              </Tooltip>
            )
          })}
        </div>
        <div className="relative mt-1.5 h-4 text-xs tabular-nums text-muted-foreground" aria-hidden="true">
          {/* At the left edge of the slice that starts on the hour. */}
          {ticks.map(({ slice: each, index }) => (
            <span key={each.start} className="absolute -translate-x-1/2" style={{ left: `${(index / slices.length) * 100}%` }}>
              {clock(each.start)}
            </span>
          ))}
        </div>
        <ul className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
          {[
            { colour: SIGNAL_VARS.perfect, label: 'All answering' },
            { colour: SIGNAL_VARS.minor, label: 'Packet loss' },
            { colour: NO_REPLY_COLOR, label: 'Not answering' },
            { colour: NO_DATA_COLOR, label: 'Nothing probed' },
          ].map(({ colour, label }) => (
            <li key={label} className="flex items-center gap-1.5">
              <span className="size-2.5 rounded-xs" style={{ background: colour }} aria-hidden="true" />
              {label}
            </li>
          ))}
        </ul>
      </div>

      <div className={cn(PANEL_INSET, 'flex flex-wrap items-center justify-between gap-3 border-t border-border bg-muted/40 py-2.5')}>
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <h3 className="text-sm font-medium">{slice ? 'Problems at that time' : 'Problems in the last 24 hours'}</h3>
          {slice && (
            <button
              type="button"
              onClick={() => setPicked(null)}
              className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-border bg-background px-2 py-0.5 text-xs tabular-nums text-muted-foreground hover:bg-muted/40"
              aria-label="Show the whole day again"
            >
              {clock(slice.start)} to {clock(slice.start + sliceMs)}
              <X size={12} strokeWidth={2} aria-hidden="true" />
            </button>
          )}
        </div>
        {counts.outage > 0 && counts.loss > 0 && (
          <SegmentedControl
            label="Which problems"
            value={show}
            onValueChange={value => setShow(value as Show)}
            options={[
              { value: 'all', label: 'All', accessory: <span className="text-[11px] tabular-nums text-muted-foreground">{counts.all}</span> },
              { value: 'outage', label: 'Not answering', accessory: <span className="text-[11px] tabular-nums text-muted-foreground">{counts.outage}</span> },
              { value: 'loss', label: 'Losing packets', accessory: <span className="text-[11px] tabular-nums text-muted-foreground">{counts.loss}</span> },
            ]}
          />
        )}
      </div>

      {shown.length === 0 && agentRows.length === 0 ? (
        <p className={cn(PANEL_INSET, 'border-t border-border py-4 text-sm text-muted-foreground')}>
          {slice && slice.lossy > 0
            ? 'Only brief packet loss then, too short to list. The monitor charts show it.'
            : slice
              ? 'Every monitor answered then.'
              : report.briefLossSpells > 0
                ? `No outages and no lasting loss. Just ${plural(report.briefLossSpells, 'brief blip')} of packet loss.`
                : 'No outages and no lasting loss.'}
          {!slice && report.fewProbeSpells > 0 && ` ${fewProbesNote(report.fewProbeSpells)}`}
        </p>
      ) : (
        <>
          <ul>{items.slice(0, PROBLEM_ROWS)}</ul>
          {folded > 0 && (
            // Folded again whenever what is listed changes: another stretch of the day, or another kind of problem.
            <div key={`${picked}:${show}`} className={cn(PANEL_INSET, 'border-t border-border')}>
              <Accordion
                defaultOpen={-1}
                items={[
                  {
                    title: plural(folded, 'more problem'),
                    content: (
                      // The panel keeps room on its right for its chevron, and greys its text: the rows have their own.
                      <div style={{ marginRight: 'calc(-1 * var(--space-8))' }}>
                        <ul className="-mx-3 text-foreground @3xl/main:-mx-4">{items.slice(PROBLEM_ROWS)}</ul>
                      </div>
                    ),
                  },
                ]}
              />
            </div>
          )}
          {!slice && report.fewProbeSpells > 0 && (
            <p className={cn(PANEL_INSET, 'border-t border-border py-2.5 text-xs text-muted-foreground')}>{fewProbesNote(report.fewProbeSpells)}</p>
          )}
        </>
      )}
    </section>
  )
}
