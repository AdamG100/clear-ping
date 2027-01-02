'use client'

import { memo, useMemo } from 'react'
import { Folder } from 'lucide-react'
import type { GroupOrder, Target } from '@/types/probe'
import { probeVocabulary } from '@/lib/probes/labels'
import { countStates, type MonitorState, type StateCounts } from '@/lib/targets/monitor-state'
import { tellsExpiry } from '@/lib/targets/kinds'
import { groupName } from '@/lib/targets/group-path'
import { buildSidebarLayout, subgroups, targetsWithin } from '@/lib/targets/sidebar-layout'
import { uptimeText, uptimeTone } from '@/lib/targets/uptime'
import { cn } from '@/lib/utils'
import { STATE_PILL, Pill } from '../monitors/status-pill'
import { COLUMN_TITLE, PANEL, PANEL_INSET, PANEL_ROW, PanelHeader } from './panel'
import { ICON } from './text'

/** The group's worst state: the one that says whether it needs opening. */
function worstState(counts: StateCounts): MonitorState {
  if (counts.down > 0) return 'down'
  if (counts.degraded > 0) return 'degraded'
  if (counts.hold > 0) return 'hold'
  if (counts.up > 0) return 'up'
  if (counts.pending > 0) return 'pending'
  return 'paused'
}

/** Name, state, how many are online and the day's uptime: as the columns of the Monitors table, narrower. */
const GROUP_GRID =
  'grid grid-cols-[minmax(0,1fr)_auto_4.5rem] items-center gap-x-3 @2xl/main:grid-cols-[minmax(0,1fr)_6rem_7rem_5.5rem]'

interface GroupLine {
  group: string
  /** A group of one has nothing to compare, so it opens its monitor. */
  only: string | null
  total: number
  online: number
  state: MonitorState
  uptime: number | null
}

const GroupLineRow = memo(function GroupLineRow({
  line,
  onSelectTarget,
  onSelectGroup,
}: {
  line: GroupLine
  onSelectTarget: (id: string) => void
  onSelectGroup: (group: string) => void
}) {
  const { group, only, total, online, state, uptime } = line
  const pill = STATE_PILL[state]
  const count = `${online} of ${total} online`
  return (
    <li>
      <button
        type="button"
        onClick={() => (only ? onSelectTarget(only) : onSelectGroup(group))}
        className={cn(PANEL_ROW, GROUP_GRID, 'w-full cursor-pointer text-left')}
        aria-label={`${groupName(group)}: ${pill.label}, ${count}`}
      >
        <span className="flex min-w-0 items-center gap-2.5">
          <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-primary/15 text-primary">
            <Folder {...ICON} />
          </span>
          <span className="min-w-0">
            <span className="block truncate text-sm font-medium text-foreground">{groupName(group)}</span>
            <span className="block truncate text-xs text-muted-foreground @2xl/main:hidden">{count}</span>
          </span>
        </span>
        <span className="flex"><Pill label={pill.label} tone={pill.tone} /></span>
        <span className="hidden text-sm tabular-nums text-foreground @2xl/main:block">{count}</span>
        <span className={cn('text-right text-sm tabular-nums @2xl/main:text-left', uptimeTone(uptime))}>{uptimeText(uptime)}</span>
      </button>
    </li>
  )
})

/**
 * The groups at the top of the sidebar, one row each, with how it stands and
 * how the day went: the network at a glance, and the way into any part of it.
 */
export function Groups({
  targets,
  groups,
  groupOrders,
  uptimeOf,
  onSelectTarget,
  onSelectGroup,
}: {
  targets: Target[]
  groups: string[]
  groupOrders: GroupOrder[]
  /** The average uptime of a set of monitors over the last day, or null where none were measured. */
  uptimeOf: (ids: string[]) => number | null
  onSelectTarget: (id: string) => void
  onSelectGroup: (group: string) => void
}) {
  const byId = useMemo(() => new Map(targets.map(target => [target.id, target])), [targets])
  const lines = useMemo<GroupLine[]>(() => {
    const layout = buildSidebarLayout(targets, groupOrders, groups)
    return subgroups(layout, '')
      .map(group => {
        const ids = targetsWithin(layout, group)
        const counts = countStates(ids.map(id => byId.get(id)).filter((target): target is Target => !!target))
        return {
          group,
          only: ids.length === 1 ? ids[0] : null,
          total: ids.length,
          online: counts.up + counts.degraded,
          state: worstState(counts),
          // A domain or certificate has no uptime, here or on the Monitors page.
          uptime: uptimeOf(ids.filter(id => !tellsExpiry(byId.get(id)!))),
        }
      })
      .filter(line => line.total > 0)
  }, [targets, groups, groupOrders, byId, uptimeOf])

  // How many of each kind of probe there are: "ICMP 22 · DNS 11".
  const kinds = useMemo(() => {
    const counts = new Map<string, number>()
    for (const target of targets) {
      const method = probeVocabulary(target.probeType).method
      counts.set(method, (counts.get(method) ?? 0) + 1)
    }
    return [...counts.entries()].sort((a, b) => b[1] - a[1])
  }, [targets])

  if (lines.length === 0) return null

  return (
    <section className={PANEL} aria-labelledby="overview-groups">
      <PanelHeader
        id="overview-groups"
        title="Groups"
        note={<span aria-label="Monitors by kind of probe" className="tabular-nums">{kinds.map(([method, count]) => `${method} ${count}`).join(' · ')}</span>}
      />
      <div className={cn(PANEL_INSET, GROUP_GRID, COLUMN_TITLE, 'hidden border-t border-border bg-muted/40 py-2 @2xl/main:grid')} aria-hidden="true">
        <span>Group</span>
        <span>Status</span>
        <span>Online</span>
        <span>Uptime (24h)</span>
      </div>
      <ul>
        {lines.map(line => (
          <GroupLineRow key={line.group} line={line} onSelectTarget={onSelectTarget} onSelectGroup={onSelectGroup} />
        ))}
      </ul>
    </section>
  )
}
