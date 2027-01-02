'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { FolderPlus, Plus, X } from 'lucide-react'
import type { GroupOrder, SparklinePoint, Target, TargetDefinition } from '@/types/probe'
import { DEFAULT_LOCAL_PROBE_NAME, type ProbeAgentSummary } from '@/types/probe-agent'
import { Badge } from '@/components/arc/badge/badge'
import { Button } from '@/components/arc/button/button'
import { Checkbox } from '@/components/arc/checkbox/checkbox'
import { EmptyScreen } from '@/components/empty-screen'
import { useToast } from '@/components/notifications'
import { ReorderableTree, type TreeGrip } from '@/components/reorderable-tree'
import { SearchResults } from '@/components/search-results'
import { targetAddressLabel } from '@/lib/probes/config'
import { groupLabel, groupWithAncestors, isWithinGroup, parentGroup, rebaseGroupPath } from '@/lib/targets/group-path'
import { tellsExpiry } from '@/lib/targets/kinds'
import { countStates, matchesMonitorFilter, monitorState, type MonitorFilter } from '@/lib/targets/monitor-state'
import { probeIdsOf } from '@/lib/targets/probes'
import type { ResolverProbeChange } from '@/lib/targets/resolver-probes'
import {
  UNGROUPED,
  buildSidebarLayout,
  groupsInOrder,
  subgroups,
  targetsWithin,
  type SidebarLayout,
} from '@/lib/targets/sidebar-layout'
import { cn } from '@/lib/utils'
import { PANE, PANE_ACTION, PANE_ACTIONS, PANE_HEADER, PANE_TITLE } from '../dashboard/pane-layout'
import { MonitorsSkeleton } from '../dashboard/skeleton'
import { useOverview } from '../dashboard/use-overview'
import { matchesProbeFrom, type ProbeFromFilter } from '../targets/probed-from'
import { DeleteTargetDialog } from '../targets/target-dialogs'
import { ROW_GRID, SHOW_FROM_2XL, SHOW_FROM_4XL } from './columns'
import { DeleteTargetsDialog } from './delete-targets-dialog'
import { GroupDialog, type GroupDialogTask } from './group-dialog'
import { GroupRow, type GroupActions } from './group-row'
import { DeferredRow } from './deferred-row'
import { type MonitorActions } from './menu'
import { MonitorRow } from './monitor-row'
import { MoveToGroupDialog } from './move-to-group-dialog'
import { ShareDialog } from './share-dialog'
import { NEVER_ANSWERED } from './status-pill'
import { SelectionBar, type BulkActions } from './selection-bar'
import { Toolbar } from './toolbar'
import { CREATE_GROUP_EVENT, readMonitorsPlace, rememberMonitorsPlace, takeCreateGroupRequest } from './page-memory'
import { useIncomingShareCode } from './use-incoming-share-code'
import type { Arrangement, MoveRefusal } from '@/lib/targets/tree-move'

const ICON = { size: 16, strokeWidth: 1.75, 'aria-hidden': true } as const

// ─── Folded groups ──────────────────────────────────────────────────────────

/** Where it is remembered which groups were left folded away. */
const COLLAPSED_GROUPS_KEY = 'collapsedGroups'

function readCollapsedGroups(): Set<string> {
  if (typeof window === 'undefined') return new Set()
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(COLLAPSED_GROUPS_KEY) ?? '[]')
    if (!Array.isArray(stored)) return new Set()
    return new Set(stored.filter((group): group is string => typeof group === 'string'))
  } catch {
    return new Set()
  }
}

function saveCollapsedGroups(groups: Set<string>) {
  try {
    if (groups.size > 0) localStorage.setItem(COLLAPSED_GROUPS_KEY, JSON.stringify([...groups]))
    else localStorage.removeItem(COLLAPSED_GROUPS_KEY)
  } catch {
    // Not remembered for next time; it still changes now.
  }
}

// ─── The page ───────────────────────────────────────────────────────────────

interface MonitorsPageProps {
  /** As the dashboard has them: with each one's newest reading and the probe agent it is probed from. */
  targets: Target[]
  series?: Record<string, SparklinePoint[]>
  /** Every group there is, as paths, including the ones with nothing in them. */
  groups: string[]
  groupOrders: GroupOrder[]
  /** The monitors have not arrived yet: there is no table to show and nothing to count. */
  loading: boolean
  /** The account signed in may look but not change anything: no way to change things is offered. */
  readOnly: boolean
  /** Moves on whenever any monitor is probed again. */
  refreshKey: number
  onSelectTarget: (id: string) => void
  onSelectGroup: (group: string) => void
  /** Open the page for adding a monitor: blank, started in a group, or as a copy of one. */
  onOpenAddTarget: (options?: { group?: string; from?: string }) => void
  onOpenEditTarget: (id: string) => void
  /** Add the monitors out of a share link. Resolves to whether they were added. */
  onImportTargets: (targets: TargetDefinition[]) => Promise<boolean>
  /** Delete several at once, and the groups given with them. Resolves to whether the delete was started. */
  onDeleteTargets: (ids: string[], groups?: string[]) => Promise<boolean>
  onDeleteTarget: (id: string) => void
  onTogglePaused: (target: Target) => Promise<void> | void
  onReorderTargets: (updates: { id: string; sortOrder: number; group?: string }[]) => void
  onReorderGroups: (groups: GroupOrder[]) => void
  /** Save a monitor or group dragged somewhere else, with the new order of where it landed. Resolves to whether it was saved. */
  onArrange: (arrangement: Arrangement) => Promise<boolean>
  onCreateGroup: (group: string) => void
  onDeleteGroup: (group: string) => void
  /** Rename a group or move it inside another: its path changes from one to the other. */
  onMoveGroup: (from: string, to: string) => void
  /** Which monitors are listed by where they are probed from: all, the local probe's, or one probe agent's. */
  probeFrom: ProbeFromFilter
  onProbeFromChange: (filter: ProbeFromFilter) => void
  probeAgents: ProbeAgentSummary[]
  /** What the local probe is called. */
  localProbeName?: string
  /** Measure every monitor in a group from the same probes. Resolves to whether that happened. */
  onSetGroupProbe?: (group: string, change: { add: string[]; remove: string[] }) => Promise<boolean>
  onSetGroupResolvers?: (group: string, changes: ResolverProbeChange[]) => Promise<boolean>
  reportError: (title: string, error?: unknown) => void
}

/**
 * Every monitor in one table, with its groups as rows that fold away: where
 * monitors are found, looked over, arranged and acted on. The sidebar used to
 * hold this list, and was an endless scroll once there were many.
 */
export function MonitorsPage({
  targets,
  series,
  groups,
  groupOrders,
  loading,
  readOnly,
  refreshKey,
  onSelectTarget,
  onSelectGroup,
  onOpenAddTarget,
  onOpenEditTarget,
  onImportTargets,
  onDeleteTargets,
  onDeleteTarget,
  onTogglePaused,
  onReorderTargets,
  onReorderGroups,
  onArrange,
  onCreateGroup,
  onDeleteGroup,
  onMoveGroup,
  probeFrom,
  onProbeFromChange,
  probeAgents,
  localProbeName,
  onSetGroupProbe,
  onSetGroupResolvers,
  reportError,
}: MonitorsPageProps) {
  const { notify } = useToast()
  // Left as they were when the page was last open (see page-memory.ts).
  const [search, setSearch] = useState(() => readMonitorsPlace().search)
  const [filter, setFilter] = useState<MonitorFilter>(() => readMonitorsPlace().filter)
  const changeSearch = useCallback((value: string) => {
    setSearch(value)
    rememberMonitorsPlace({ search: value })
  }, [])
  const changeFilter = useCallback((value: MonitorFilter) => {
    setFilter(value)
    rememberMonitorsPlace({ filter: value })
  }, [])
  const [selection, setSelection] = useState<Set<string>>(() => new Set())
  const [collapsedGroups, setCollapsedGroups] = useState<Set<string>>(readCollapsedGroups)
  const [groupTask, setGroupTask] = useState<GroupDialogTask | null>(null)
  // Held by id, so the dialog always describes the monitor as it is now and
  // closes by itself if the monitor goes away underneath it.
  const [deletingId, setDeletingId] = useState<string | null>(null)
  // Open while set; `ids` are the monitors to start ticked, none for all of them.
  const [share, setShare] = useState<{ ids?: string[] } | null>(null)
  const [bulkDelete, setBulkDelete] = useState<{ ids: string[] } | null>(null)
  const [moving, setMoving] = useState(false)
  const [incomingShareCode, clearIncomingShareCode] = useIncomingShareCode()

  // Where the page was scrolled to is kept as it moves, but only while this is
  // the page on show: leaving it for a shorter page clamps the scroll to the
  // top, and that is not where it was left.
  useEffect(() => {
    const root = document.querySelector<HTMLElement>('[data-scroll-root]')
    if (!root) return
    const remember = () => {
      if (window.location.pathname === '/monitors') rememberMonitorsPlace({ scrollTop: root.scrollTop })
    }
    root.addEventListener('scroll', remember, { passive: true })
    return () => root.removeEventListener('scroll', remember)
  }, [])
  // And put back once the table is there to scroll.
  const scrollRestored = useRef(false)
  useEffect(() => {
    if (loading || scrollRestored.current) return
    scrollRestored.current = true
    const root = document.querySelector<HTMLElement>('[data-scroll-root]')
    if (root) root.scrollTop = readMonitorsPlace().scrollTop
  }, [loading])

  // Asked for from elsewhere (the quick switcher): the form for a new group.
  const openCreateGroup = useCallback(() => setGroupTask({ kind: 'create', parent: '' }), [])
  useEffect(() => {
    if (readOnly) return
    const open = () => {
      if (takeCreateGroupRequest()) openCreateGroup()
    }
    open()
    window.addEventListener(CREATE_GROUP_EVENT, open)
    return () => window.removeEventListener(CREATE_GROUP_EVENT, open)
  }, [readOnly, openCreateGroup])

  const day = useOverview(refreshKey, reportError)
  const dayById = useMemo(() => new Map((day?.targets ?? []).map(entry => [entry.targetId, entry])), [day])

  const targetsById = useMemo(() => new Map(targets.map(target => [target.id, target])), [targets])

  // The arrangement the server knows about...
  const savedLayout = useMemo(() => buildSidebarLayout(targets, groupOrders, groups), [targets, groupOrders, groups])
  // Every group a monitor could be put in, in the order they are listed.
  const availableGroups = useMemo(() => groupsInOrder(savedLayout).filter(group => group !== UNGROUPED), [savedLayout])

  // ...and the one on screen, which runs ahead of it while a row is being
  // dragged and is only written back on the drop.
  const [layout, setLayout] = useState<SidebarLayout>(savedLayout)
  // Whether a row is held in the air.
  const [holding, setHolding] = useState(false)

  // Resync when the saved arrangement changes. Held off for the length of a
  // drag: the list is re-read every 30 seconds, and a refresh landing mid-drag
  // would snap the row out of the user's hand and back to where it started.
  const [syncedLayout, setSyncedLayout] = useState(savedLayout)
  if (syncedLayout !== savedLayout && !holding) {
    setSyncedLayout(savedLayout)
    setLayout(savedLayout)
  }

  // ─── What is shown ─────────────────────────────────────────────────────────

  // A filter for a probe agent no monitor uses any more lists everything again.
  const agentsInUse = useMemo(
    () =>
      probeAgents
        .filter(agent => targets.some(target => probeIdsOf(target).includes(agent.id)))
        .sort((a, b) => a.name.localeCompare(b.name)),
    [targets, probeAgents]
  )
  const fromFilter: ProbeFromFilter =
    probeFrom === 'all' || probeFrom === 'local' || agentsInUse.some(agent => agent.id === probeFrom) ? probeFrom : 'all'

  const query = search.trim().toLowerCase()
  const filtering = query !== '' || filter !== 'all' || fromFilter !== 'all'

  // The monitors the search and the probe filter leave, counted by what each
  // filter would show: the number beside a choice is what choosing it gives.
  const filterCounts = useMemo(() => {
    const counts: Record<MonitorFilter, number> = { all: 0, failing: 0, up: 0, paused: 0 }
    for (const target of targets) {
      if (!matchesProbeFrom(target, fromFilter)) continue
      if (query && !target.name.toLowerCase().includes(query) && !targetAddressLabel(target).toLowerCase().includes(query)) continue
      const state = monitorState(target)
      for (const key of Object.keys(counts) as MonitorFilter[]) if (matchesMonitorFilter(state, key)) counts[key]++
    }
    return counts
  }, [targets, fromFilter, query])

  const matches = useCallback(
    (target: Target) =>
      matchesProbeFrom(target, fromFilter) &&
      matchesMonitorFilter(monitorState(target), filter) &&
      (!query || target.name.toLowerCase().includes(query) || targetAddressLabel(target).toLowerCase().includes(query)),
    [fromFilter, filter, query]
  )

  interface Block {
    group: string
    label: string
    /** The monitors listed under its header: its own, not those of the groups inside it. */
    ids: string[]
    /** Every monitor in it and in the groups inside it, that the filters leave. */
    memberIds: string[]
  }

  // Only while filtering: the tree is not shown then, and each group is listed by its whole path.
  const blocks = useMemo<Block[]>(() => {
    if (!filtering) return []
    return groupsInOrder(savedLayout)
      .map(group => {
        const ids = (savedLayout.items[group] ?? []).filter(id => {
          const target = targetsById.get(id)
          return !!target && matches(target)
        })
        return { group, label: group === UNGROUPED ? UNGROUPED : groupLabel(group), ids, memberIds: ids }
      })
      .filter(block => block.ids.length > 0)
  }, [filtering, savedLayout, targetsById, matches])

  const listedIds = useMemo(
    () =>
      filtering
        ? blocks.flatMap(block => block.ids)
        : groupsInOrder(layout).flatMap(group => (layout.items[group] ?? []).filter(id => targetsById.has(id))),
    [filtering, blocks, layout, targetsById]
  )

  // ─── Ticking ───────────────────────────────────────────────────────────────

  // Only what is still there: the list is reloaded behind whatever is ticked.
  const chosen = useMemo(() => targets.filter(target => selection.has(target.id) && !target.deleting), [targets, selection])
  const toggleOne = useCallback((id: string, ticked: boolean) => {
    setSelection(current => {
      const next = new Set(current)
      if (ticked) next.add(id)
      else next.delete(id)
      return next
    })
  }, [])
  const toggleMany = (ids: string[], ticked: boolean) => {
    setSelection(current => {
      const next = new Set(current)
      for (const id of ids) {
        if (ticked) next.add(id)
        else next.delete(id)
      }
      return next
    })
  }
  const tickState = (ids: string[]): boolean | 'indeterminate' => {
    const ticked = ids.filter(id => selection.has(id)).length
    return ticked === 0 ? false : ticked === ids.length ? true : 'indeterminate'
  }

  // ─── Groups ────────────────────────────────────────────────────────────────

  const setCollapsed = (next: Set<string>) => {
    setCollapsedGroups(next)
    saveCollapsedGroups(next)
  }
  const toggleCollapse = useCallback(
    (group: string) => {
      const next = new Set(collapsedGroups)
      if (next.has(group)) next.delete(group)
      else next.add(group)
      setCollapsed(next)
    },
    [collapsedGroups]
  )

  const handleCreateGroup = (group: string) => {
    setGroupTask(null)
    // Made inside a group that is folded away, it would appear nowhere.
    const hidden = groupWithAncestors(group).filter(ancestor => collapsedGroups.has(ancestor))
    if (hidden.length > 0) setCollapsed(new Set([...collapsedGroups].filter(folded => !hidden.includes(folded))))
    onCreateGroup(group)
  }
  const handleDeleteGroup = (group: string) => {
    setGroupTask(null)
    onDeleteGroup(group)
  }
  const handleMoveGroup = (from: string, to: string) => {
    setGroupTask(null)
    // A group that was folded away stays folded under its new name.
    setCollapsed(new Set([...collapsedGroups].map(group => rebaseGroupPath(group, from, to))))
    onMoveGroup(from, to)
  }
  const openEditGroup = useCallback(
    (group: string) =>
      setGroupTask({
        kind: 'edit',
        group,
        targets: targetsWithin(savedLayout, group).length,
        groups: groupsInOrder(savedLayout, group).length,
      }),
    [savedLayout]
  )

  /** One place up or down among the groups beside it, saved as their order. */
  const moveGroupBy = useCallback(
    (group: string, step: -1 | 1) => {
      const siblings = subgroups(savedLayout, parentGroup(group)).filter(other => other !== UNGROUPED)
      const from = siblings.indexOf(group)
      const to = from + step
      if (from === -1 || to < 0 || to >= siblings.length) return
      const ordered = [...siblings]
      ;[ordered[from], ordered[to]] = [ordered[to], ordered[from]]
      onReorderGroups(ordered.map((name, sortOrder) => ({ groupName: name, sortOrder })))
    },
    [savedLayout, onReorderGroups]
  )

  const groupActionsFor = (group: string): GroupActions | undefined => {
    if (group === UNGROUPED) return undefined
    const siblings = subgroups(savedLayout, parentGroup(group)).filter(other => other !== UNGROUPED)
    const index = siblings.indexOf(group)
    return {
      compare: onSelectGroup,
      share: groupToShare => setShare({ ids: targetsWithin(savedLayout, groupToShare) }),
      addMonitor: readOnly ? undefined : groupToFill => onOpenAddTarget({ group: groupToFill }),
      addGroupInside: readOnly ? undefined : parent => setGroupTask({ kind: 'create', parent }),
      edit: readOnly ? undefined : openEditGroup,
      moveUp: readOnly || filtering || index <= 0 ? undefined : target => moveGroupBy(target, -1),
      moveDown: readOnly || filtering || index === -1 || index >= siblings.length - 1 ? undefined : target => moveGroupBy(target, 1),
    }
  }

  // ─── Monitors ──────────────────────────────────────────────────────────────

  // Stable, so that the rows they are handed to are not drawn again each time the page is.
  const actions = useMemo<MonitorActions>(
    () => ({
      open: onSelectTarget,
      share: target => setShare({ ids: [target.id] }),
      edit: readOnly ? undefined : target => onOpenEditTarget(target.id),
      duplicate: readOnly ? undefined : target => onOpenAddTarget({ from: target.id }),
      togglePaused: readOnly ? undefined : target => void onTogglePaused(target),
      remove: readOnly ? undefined : setDeletingId,
    }),
    [onSelectTarget, onOpenEditTarget, onOpenAddTarget, onTogglePaused, readOnly]
  )

  const bulk: BulkActions = {
    moveToGroup: readOnly ? undefined : () => setMoving(true),
    pause: readOnly ? undefined : () => void setPaused(true),
    resume: readOnly ? undefined : () => void setPaused(false),
    share: () => setShare({ ids: chosen.map(target => target.id) }),
    remove: readOnly ? undefined : () => setBulkDelete({ ids: chosen.map(target => target.id) }),
    edit: readOnly || chosen.length !== 1 ? undefined : () => onOpenEditTarget(chosen[0].id),
  }

  /** One at a time: each is its own change, and says so. */
  async function setPaused(paused: boolean) {
    for (const target of chosen) {
      if ((target.status === 'paused') !== paused) await onTogglePaused(target)
    }
  }

  const moveChosenTo = (group: string) => {
    const end = savedLayout.items[group || UNGROUPED]?.length ?? 0
    onReorderTargets(chosen.map((target, index) => ({ id: target.id, sortOrder: end + index, group })))
    notify({ tone: 'info', title: `Moved ${chosen.length} monitor${chosen.length === 1 ? '' : 's'}`, detail: group ? `Into ${groupLabel(group)}.` : 'Out of their groups.' })
    setSelection(new Set())
  }

  const closeShare = () => {
    setShare(null)
    // Dealt with, whichever way: a refresh should not bring the import back.
    clearIncomingShareCode()
  }

  // The monitors that cannot be measured as the others are, said apart from the filters.
  const silent = targets.filter(target => target.status !== 'paused' && !target.onHold && target.neverAnswered).length
  const pending = targets.filter(target => monitorState(target) === 'pending').length - silent
  const held = countStates(targets).hold
  const membersOf = (ids: string[]) => ids.map(id => targetsById.get(id)).filter((target): target is Target => !!target)
  const uptimeOf = (id: string) => {
    const entry = dayById.get(id)
    return entry && entry.probes > 0 ? entry.uptimePercent : null
  }
  // The two columns hold an expiry for some kinds: their titles say so once there is one.
  const showsExpiry = targets.some(tellsExpiry)

  const deletingTarget = deletingId ? targetsById.get(deletingId) ?? null : null
  const canDrag = !readOnly && !filtering

  // One drop: saved as a whole, and the arrangement on screen put back if it is not.
  const handleArrange = useCallback(
    async (arrangement: Arrangement) => {
      const move = arrangement.groupMove
      // A group that was folded away stays folded under its new path.
      if (move) setCollapsed(new Set([...collapsedGroups].map(group => rebaseGroupPath(group, move.from, move.to))))
      const saved = await onArrange(arrangement)
      if (!saved && move) setCollapsed(collapsedGroups)
      return saved
    },
    [onArrange, collapsedGroups]
  )
  const refuseMove = useCallback(
    (_reason: MoveRefusal, name: string, parent: string) =>
      notify({
        tone: 'warning',
        title: `A group named ${name} is already there`,
        detail: parent ? `In ${groupLabel(parent)}.` : 'At the top level.',
      }),
    [notify]
  )
  const openGroup = useCallback(
    (group: string) => {
      if (!collapsedGroups.has(group)) return
      const next = new Set(collapsedGroups)
      next.delete(group)
      setCollapsedGroups(next)
      saveCollapsedGroups(next)
    },
    [collapsedGroups]
  )

  /** A monitor's row, with the grip that moves it where it can be moved. */
  const monitorRow = (id: string, indent: number, grip?: TreeGrip) => {
    const target = targetsById.get(id)
    if (!target) return null
    return (
      <DeferredRow>
        <MonitorRow
          target={target}
          day={dayById.get(id)}
          trace={series?.[id]}
          checked={selection.has(id)}
          onCheckedChange={toggleOne}
          indent={indent}
          actions={actions}
          grip={grip}
        />
      </DeferredRow>
    )
  }
  const empty = !loading && targets.length === 0

  return (
    <div className={PANE}>
      <header className={PANE_HEADER}>
        <div className="min-w-0">
          <h1 className={PANE_TITLE}>Monitors</h1>
          <p className="mt-1 text-sm text-muted-foreground">Everything ClearPing measures, how each is doing now, and the groups they sit in.</p>
        </div>
        {!readOnly && (
          <div className={PANE_ACTIONS}>
            <span className={PANE_ACTION}>
              <Button type="button" variant="secondary" size="sm" className="w-full" onClick={() => setGroupTask({ kind: 'create', parent: '' })}>
                <FolderPlus {...ICON} />
                Create group
              </Button>
            </span>
            <span className={PANE_ACTION}>
              <Button type="button" size="sm" className="w-full" onClick={() => onOpenAddTarget()}>
                <Plus {...ICON} />
                Add monitor
              </Button>
            </span>
          </div>
        )}
      </header>

      {/* No dropdown: a list is narrowed to one probe from the Overview or
          Settings, and this says so and puts it back. */}
      {fromFilter !== 'all' && (
        <button
          type="button"
          onClick={() => onProbeFromChange('all')}
          aria-label="Show monitors from every probe"
          className="inline-flex w-fit max-w-full cursor-pointer items-center gap-1.5 rounded-full border border-border bg-background px-2.5 py-1 text-xs text-foreground hover:bg-muted/40"
        >
          <span className="truncate">
            Measured by {fromFilter === 'local' ? localProbeName ?? DEFAULT_LOCAL_PROBE_NAME : agentsInUse.find(agent => agent.id === fromFilter)?.name}
          </span>
          <X size={12} strokeWidth={2} aria-hidden="true" className="shrink-0 text-muted-foreground" />
        </button>
      )}

      <section className="overflow-hidden rounded-3xl border border-border bg-card text-foreground" aria-label="Monitors">
        {loading ? (
          <MonitorsSkeleton />
        ) : empty ? (
          <div className="p-6">
            <EmptyScreen
              art="monitors"
              title="No monitors yet"
              description={readOnly ? 'An admin or editor can add monitors. Until then there is nothing to measure.' : 'A monitor measures a host, a website, a DNS server or a game server, so you see when it slows down or stops answering.'}
              action={
                readOnly ? undefined : (
                  <Button type="button" onClick={() => onOpenAddTarget()}>
                    <Plus {...ICON} />
                    Add monitor
                  </Button>
                )
              }
              guide="/docs/monitors"
            />
          </div>
        ) : (
          <>
            <Toolbar
              search={search}
              onSearchChange={changeSearch}
              filter={filter}
              onFilterChange={changeFilter}
              counts={filterCounts}
              onShareOrImport={() => setShare({})}
            />
            {(pending > 0 || silent > 0 || held > 0) && (
              <div className="flex flex-wrap items-center gap-1.5 px-3 pb-3 @3xl/main:px-4">
                {pending > 0 && <Badge size="sm">{pending} pending</Badge>}
                {silent > 0 && <Badge size="sm" title={NEVER_ANSWERED}>{silent} no answer</Badge>}
                {held > 0 && <Badge size="sm" tone="warning" title="No readings: their probe agent is down">{held} on hold</Badge>}
              </div>
            )}

            <div role="table" aria-label="Monitors">
              <div role="rowgroup">
                <div role="row" className={cn(ROW_GRID, 'border-t border-border py-2 text-xs text-muted-foreground')}>
                  <div role="columnheader">
                    <Checkbox
                      checked={listedIds.length > 0 && listedIds.every(id => selection.has(id)) ? true : listedIds.some(id => selection.has(id)) ? 'indeterminate' : false}
                      onCheckedChange={next => toggleMany(listedIds, next === true)}
                      aria-label="Select every monitor listed"
                      disabled={listedIds.length === 0}
                    />
                  </div>
                  <div role="columnheader">Monitor</div>
                  <div role="columnheader">Status</div>
                  <div role="columnheader" className={SHOW_FROM_2XL} title="Uptime is over the last 24 hours">{showsExpiry ? 'Uptime / time left' : 'Uptime (24h)'}</div>
                  <div role="columnheader" className={SHOW_FROM_4XL} title="Response is over the last 24 hours">{showsExpiry ? 'Response / expires' : 'Response (24h)'}</div>
                  <div role="columnheader" className={SHOW_FROM_4XL}>Interval</div>
                  <div role="columnheader" className={SHOW_FROM_4XL}>Last check</div>
                  <div role="columnheader" className="sr-only">Actions</div>
                </div>
              </div>

              <SearchResults query={query}>
                {filtering ? (
                  <>
                    {/* Out of the tree: a plain list, each group by its whole path, nothing to drag. */}
                    {blocks.map(({ group, label, ids, memberIds }) => (
                      <div key={group} role="rowgroup" data-group={group}>
                        <GroupRow
                          group={group}
                          label={label}
                          depth={0}
                          members={memberIds.length}
                          targets={membersOf(memberIds)}
                          uptimeOf={uptimeOf}
                          collapsed={false}
                          ticked={tickState(memberIds)}
                          onToggleCollapse={toggleCollapse}
                          onToggleTicked={(_, ticked) => toggleMany(memberIds, ticked)}
                        />
                        {ids.map(id => (
                          <div key={id} role="presentation" className="relative select-none border-t border-border">
                            {monitorRow(id, 0)}
                          </div>
                        ))}
                      </div>
                    ))}
                    {blocks.length === 0 && <div className="border-t border-border"><EmptyScreen compact art="search" title="No monitors match" description="Try another name or address, or clear the search and filters." action={<Button type="button" variant="secondary" size="sm" onClick={() => { changeSearch(''); changeFilter('all'); onProbeFromChange('all') }}>Clear search and filters</Button>} /></div>}
                  </>
                ) : (
                  <ReorderableTree
                    layout={layout}
                    onLayoutChange={setLayout}
                    onMove={handleArrange}
                    onRefuse={refuseMove}
                    onDraggingChange={setHolding}
                    collapsed={collapsedGroups}
                    onOpen={openGroup}
                    disabled={!canDrag}
                    className="select-none"
                    nameOfMonitor={id => targetsById.get(id)?.name ?? id}
                    renderFolder={({ path, name, depth, collapsed, grip, dropState }) => {
                      const memberIds = targetsWithin(layout, path).filter(id => targetsById.has(id))
                      return (
                        <GroupRow
                          group={path}
                          label={name}
                          depth={depth}
                          members={memberIds.length}
                          targets={membersOf(memberIds)}
                          uptimeOf={uptimeOf}
                          collapsed={collapsed}
                          ticked={tickState(memberIds)}
                          dropState={dropState}
                          grip={grip}
                          actions={groupActionsFor(path)}
                          onToggleCollapse={toggleCollapse}
                          onToggleTicked={(_, ticked) => toggleMany(memberIds, ticked)}
                        />
                      )
                    }}
                    renderUngrouped={({ dropState }) => {
                      const memberIds = (layout.items[UNGROUPED] ?? []).filter(id => targetsById.has(id))
                      return (
                        <GroupRow
                          group={UNGROUPED}
                          label={UNGROUPED}
                          depth={0}
                          members={memberIds.length}
                          targets={membersOf(memberIds)}
                          uptimeOf={uptimeOf}
                          collapsed={collapsedGroups.has(UNGROUPED)}
                          ticked={tickState(memberIds)}
                          dropState={dropState}
                          onToggleCollapse={toggleCollapse}
                          onToggleTicked={(_, ticked) => toggleMany(memberIds, ticked)}
                        />
                      )
                    }}
                    renderLeaf={({ id, depth, grip }) => monitorRow(id, depth * 20, grip)}
                    renderEmpty={(group, depth) => (
                      <div
                        className="flex min-h-12 flex-wrap items-center gap-x-1 border-t border-border py-2 pr-3 text-xs text-muted-foreground"
                        style={{ paddingLeft: 48 + depth * 20 + 20 }}
                      >
                        {readOnly ? (
                          'Empty'
                        ) : (
                          <>
                            Empty. Drag a monitor here, or
                            <Button type="button" variant="ghost" size="sm" onClick={() => onOpenAddTarget({ group })}>
                              add one
                            </Button>
                          </>
                        )}
                      </div>
                    )}
                  />
                )}
              </SearchResults>
            </div>
            {canDrag ? null : filtering && !readOnly && (
              <p className="border-t border-border px-4 py-2 text-xs text-muted-foreground">
                Clear the search and filters to drag monitors and groups into a new order.
              </p>
            )}
          </>
        )}
      </section>

      <SelectionBar count={chosen.length} actions={bulk} onClear={() => setSelection(new Set())} />

      <GroupDialog
        task={groupTask}
        groups={availableGroups}
        probeAgents={probeAgents}
        localProbeName={localProbeName}
        memberTargets={groupTask?.kind === 'edit' ? targets.filter(target => !!target.group && isWithinGroup(target.group, groupTask.group)) : []}
        onSetResolvers={onSetGroupResolvers}
        memberProbes={
          groupTask?.kind === 'edit'
            ? targets.filter(target => !!target.group && isWithinGroup(target.group, groupTask.group)).map(target => probeIdsOf(target))
            : []
        }
        onCancel={() => setGroupTask(null)}
        onCreate={handleCreateGroup}
        onMove={handleMoveGroup}
        onDelete={handleDeleteGroup}
        onSetProbe={onSetGroupProbe}
      />

      {/* Arriving by a share link opens it at the import, but not before the
          monitors have loaded: until then it cannot say which of the incoming
          ones are already here. */}
      <ShareDialog
        open={share !== null || (incomingShareCode !== null && !loading)}
        onOpenChange={open => {
          if (open) setShare({})
          else closeShare()
        }}
        existing={targets}
        groupOrders={groupOrders}
        incomingCode={incomingShareCode}
        preselected={share?.ids}
        canImport={!readOnly}
        probeAgents={probeAgents}
        localProbeName={localProbeName}
        onImport={async imported => {
          const added = await onImportTargets(imported)
          if (added) closeShare()
          return added
        }}
      />

      <DeleteTargetsDialog
        open={bulkDelete !== null}
        onOpenChange={open => { if (!open) setBulkDelete(null) }}
        targets={targets}
        groupOrders={groupOrders}
        groups={groups}
        preselected={bulkDelete?.ids}
        onDelete={async (ids, deletedGroups) => {
          const started = await onDeleteTargets(ids, deletedGroups)
          if (started) setSelection(new Set())
          return started
        }}
      />

      <MoveToGroupDialog open={moving} onOpenChange={setMoving} count={chosen.length} groups={availableGroups} onMove={moveChosenTo} />

      {/* Nothing is deleted from the row itself: its menu only asks. */}
      <DeleteTargetDialog
        target={deletingTarget}
        onCancel={() => setDeletingId(null)}
        onConfirm={id => { setDeletingId(null); onDeleteTarget(id) }}
        onPause={target => void onTogglePaused(target)}
      />
    </div>
  )
}
