'use client'

import { useCallback, useMemo } from 'react'
import { Plus } from 'lucide-react'
import type { GroupOrder, Target } from '@/types/probe'
import type { OverviewReport } from '@/types/overview'
import { DEFAULT_LOCAL_PROBE_NAME, type ProbeAgentSummary } from '@/types/probe-agent'
import { Button } from '@/components/arc/button/button'
import { EmptyScreen } from '@/components/empty-screen'
import { alertTitle } from '@/lib/alerts/delivery'
import { humanDuration } from '@/lib/reports/evidence'
import { monitorState } from '@/lib/targets/monitor-state'
import { uptimeText } from '@/lib/targets/uptime'
import type { AlertResponse } from '../alerts/alerts-view'
import { PANE, PANE_HEADER, PANE_TITLE } from '../dashboard/pane-layout'
import { BlacklistsGlance } from './blacklists'
import { Day } from './day'
import { Groups } from './groups'
import { MergeNotice } from './merge-notice'
import { Probes } from './probes'
import { RoutingGlance } from './routing'
import { OverviewDaySkeleton, OverviewSkeleton } from './skeleton'
import { asMeasured, standing } from './standing'
import { Summary, type Figure } from './summary'
import { clock, ICON, nameList, plural } from './text'
import { useOverview } from '../dashboard/use-overview'

/**
 * Everything at a glance, and where the dashboard opens.
 *
 * Most important first: is anything wrong now, then how the day has gone,
 * then the network as a whole. What is wrong now comes from the readings the
 * sidebar already has. The day comes from /api/overview, which reads every
 * probe in it and puts the failures that happened together into one event,
 * with where the fault lay. Every problem leads to the target it was on.
 */

interface OverviewPageProps {
  /** As the sidebar has them: with each one's newest reading and the probe agent it is probed from. */
  targets: Target[]
  probeAgents: ProbeAgentSummary[]
  /** What the local probe is called. */
  localProbeName?: string
  alerts: AlertResponse[]
  groups: string[]
  groupOrders: GroupOrder[]
  loaded: boolean
  /** Moves on whenever any target is probed again. */
  refreshKey: number
  readOnly: boolean
  onSelectTarget: (id: string) => void
  onSelectGroup: (group: string) => void
  /** Lists the targets probed from one place in the sidebar: a probe agent's id, or `local` for this server. */
  onShowTargetsFrom: (from: string) => void
  onAddTarget: () => void
  onOpenBlacklists: () => void
  onOpenRouting: () => void
  onOpenRoutingPrefix: (id: string) => void
  /** Settings, Probes: where monitors set up once for each probe are merged. */
  onOpenProbeSettings?: () => void
  reportError: (title: string, error?: unknown) => void
}

export function OverviewPage({
  targets: allTargets,
  probeAgents,
  localProbeName = DEFAULT_LOCAL_PROBE_NAME,
  alerts,
  groups,
  groupOrders,
  loaded,
  refreshKey,
  readOnly,
  onSelectTarget,
  onSelectGroup,
  onShowTargetsFrom,
  onAddTarget,
  onOpenBlacklists,
  onOpenRouting,
  onOpenRoutingPrefix,
  onOpenProbeSettings,
  reportError,
}: OverviewPageProps) {
  // The day leaves out the checks that have never answered; so does now.
  const targets = useMemo(() => allTargets.map(asMeasured), [allTargets])
  const now = useMemo(() => standing(targets), [targets])
  const targetsById = useMemo(() => new Map(targets.map(target => [target.id, target])), [targets])

  // The day has a spell going on that the latest readings say is over: read it again soon, to have it end.
  const isBehind = useCallback(
    (report: OverviewReport) =>
      report.events.some(
        event => event.ongoing && event.targets.some(each => {
          const target = targetsById.get(each.targetId)
          return target !== undefined && monitorState(target) === 'up'
        })
      ) ||
      Object.entries(report.probeAgentOutages).some(
        ([id, outages]) => outages.some(outage => outage.end === null) && probeAgents.find(agent => agent.id === id)?.state === 'online'
      ),
    [targetsById, probeAgents]
  )
  const report = useOverview(refreshKey, reportError, isBehind)
  const agentsDown = probeAgents.filter(agent => agent.state !== 'online' && agent.state !== 'unpaired')

  const day = useMemo(() => {
    if (!report) return null
    const measured = report.targets.filter(each => each.probes > 0 && targetsById.has(each.targetId))
    const outages = report.events.filter(event => event.kind === 'outage')
    return {
      fullyUp: measured.filter(each => each.uptimePercent === 100).length,
      meanUptime: measured.length > 0 ? measured.reduce((sum, each) => sum + each.uptimePercent, 0) / measured.length : null,
      outages: outages.length,
      longest: outages.length > 0 ? Math.max(...outages.map(event => event.durationMs)) : null,
      uptimeById: new Map(measured.map(each => [each.targetId, each.uptimePercent])),
    }
  }, [report, targetsById])

  const uptimeOf = useCallback(
    (ids: string[]) => {
      const known = ids.map(id => day?.uptimeById.get(id)).filter((uptime): uptime is number => uptime !== undefined)
      return known.length > 0 ? known.reduce((sum, uptime) => sum + uptime, 0) / known.length : null
    },
    [day]
  )

  const enabledAlerts = alerts.filter(alert => alert.enabled)
  const firing = enabledAlerts.filter(alert => alert.targets.some(entry => entry.state === 'firing'))

  if (loaded && targets.length === 0) {
    return (
      <div className="flex h-full items-center justify-center p-6">
        <EmptyScreen
          art="overview"
          title="Nothing is being watched yet"
          description={readOnly
            ? 'The overview fills in once a monitor has its first readings. Ask an admin or editor to add one.'
            : 'Add a monitor to start measuring its latency and packet loss. The overview fills in from its first readings.'}
          action={readOnly ? undefined : <Button onClick={onAddTarget}><Plus {...ICON} />Add monitor</Button>}
          guide="/docs/overview"
        />
      </div>
    )
  }

  const sourcesLine =
    probeAgents.length === 0 ? 'measured by the local probe' : `measured by the local probe and ${plural(probeAgents.length, 'probe agent')}`

  // Until the targets are in, the page has nothing true to say: its figures
  // would read 0 of 0 and its headline that it waits for the first readings.
  // A placeholder in its shape holds the place instead.
  if (!loaded) {
    return (
      <div className={PANE}>
        <header className={PANE_HEADER}>
          <div className="min-w-0">
            <h1 className={PANE_TITLE}>Overview</h1>
            <div className="mt-2 h-4 w-64 max-w-full animate-pulse rounded-md bg-muted motion-reduce:animate-none" aria-hidden="true" />
          </div>
        </header>
        <OverviewSkeleton />
      </div>
    )
  }

  const reading = 'Reading the last 24 hours'
  const figures: Figure[] = [
    { label: 'Answering now', value: now.answering.length, context: `of ${now.active.length} being measured` },
    {
      label: 'Up all day',
      value: day?.fullyUp ?? 0,
      context: day?.meanUptime != null ? `Average uptime ${uptimeText(day.meanUptime)}` : reading,
    },
    {
      label: 'Outages, last 24h',
      value: day?.outages ?? 0,
      context: day ? (day.longest !== null ? `Longest ${humanDuration(day.longest)}` : 'None') : reading,
    },
    {
      label: 'Alerts firing',
      value: firing.length,
      bad: true,
      context:
        firing.length > 0
          ? nameList(firing.map(alertTitle), 2)
          : enabledAlerts.length > 0
            ? `${plural(enabledAlerts.length, 'alert')} set up, all quiet`
            : 'No alerts set up',
    },
  ]

  return (
    <div className={PANE}>
      <header className={PANE_HEADER}>
        <div className="min-w-0">
          <h1 className={PANE_TITLE}>Overview</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {plural(targets.length, 'monitor')} {sourcesLine}
            {now.paused > 0 ? `, ${now.paused} paused` : ''}
          </p>
        </div>
        {refreshKey > 0 && <p className="text-sm tabular-nums text-muted-foreground">Last reading {clock(refreshKey)}</p>}
      </header>

      {!readOnly && onOpenProbeSettings && <MergeNotice onReview={onOpenProbeSettings} />}

      <Summary now={now} agentsDown={agentsDown} figures={figures} />

      {/* Most important first: the day and what went wrong in it, with what is
          still going on at the top of its list, then the network as a whole.
          A list of only what is wrong now said the same again above it. */}
      {report ? (
        <Day
          report={report}
          targetsById={targetsById}
          probeAgents={probeAgents}
          localProbeName={localProbeName}
          onSelectTarget={onSelectTarget}
          onShowTargetsFrom={onShowTargetsFrom}
        />
      ) : (
        <OverviewDaySkeleton />
      )}

      <BlacklistsGlance summary={report?.blacklists} onSelectTarget={onSelectTarget} onOpenBlacklists={onOpenBlacklists} />

      <RoutingGlance onOpenRouting={onOpenRouting} onOpenPrefix={onOpenRoutingPrefix} />

      <Groups
        targets={targets}
        groups={groups}
        groupOrders={groupOrders}
        uptimeOf={uptimeOf}
        onSelectTarget={onSelectTarget}
        onSelectGroup={onSelectGroup}
      />

      <Probes targets={targets} probeAgents={probeAgents} localProbeName={localProbeName} onShowTargetsFrom={onShowTargetsFrom} />
    </div>
  )
}
