'use client'

import { Fragment, useCallback, useMemo, useState } from 'react'
import { ChevronDown, Folder, LoaderCircle, Plus, RefreshCw } from 'lucide-react'
import { Badge, type BadgeTone } from '@/components/arc/badge/badge'
import { Button } from '@/components/arc/button/button'
import { EmptyScreen } from '@/components/empty-screen'
import { SearchField } from '@/components/arc/search-field/search-field'
import { useToast } from '@/components/notifications'
import { ReorderableTree, type FolderDropState, type TreeGrip } from '@/components/reorderable-tree'
import { SearchResults } from '@/components/search-results'
import { groupLabel } from '@/lib/targets/group-path'
import { UNGROUPED, buildSidebarLayout, targetsWithin, type SidebarLayout } from '@/lib/targets/sidebar-layout'
import type { Arrangement, MoveRefusal } from '@/lib/targets/tree-move'
import { blacklistItems } from '@/lib/probes/blacklist/address'
import { blacklistStanding, listsListing, resultsOf, type BlacklistStanding } from '@/lib/probes/blacklist/standing'
import { monitorMenuItems, type MonitorActions } from '../monitors/menu'
import { LastCheck } from '../monitors/last-check'
import { RowGrip } from '../monitors/row-grip'
import { RowMenu } from '../monitors/row-menu'
import { PANE, PANE_ACTION, PANE_ACTIONS, PANE_HEADER, PANE_TITLE } from '../dashboard/pane-layout'
import { AddSndsKey } from '../targets/snds-key-button'
import { useSndsSetup } from '../targets/use-snds'
import { Masked } from '../privacy/masked'
import { BlacklistPanel } from '../targets/blacklist-panel'
import { cn } from '@/lib/utils'
import type { GroupOrder, LatestMeasurement, Target } from '@/types/probe'

const ICON = { size: 16, strokeWidth: 1.75, 'aria-hidden': true } as const

const STANDING_TONE: Record<BlacklistStanding['state'], BadgeTone> = {
  clean: 'success',
  listed: 'danger',
  unchecked: 'neutral',
  error: 'warning',
}

interface BlacklistsPageProps {
  /** Only the blacklist monitors. */
  targets: Target[]
  /** Where the groups were put in order, for the tree they are listed in. */
  groupOrders: GroupOrder[]
  /** Save a check or group dragged somewhere else. Resolves to whether it was saved. */
  onArrange: (arrangement: Arrangement) => Promise<boolean>
  latest: Record<string, LatestMeasurement>
  loading: boolean
  readOnly: boolean
  /** The ids being checked right now, for their buttons. */
  checking: ReadonlySet<string>
  onAdd: () => void
  onCheckNow: (id: string) => void
  /** Open the monitor's own page, which has the history of checks. */
  onOpen: (id: string) => void
  actions: MonitorActions
}

/** A group in the list of checks: its name, how many are in it, and the grip that moves it. */
function FolderRow({
  name,
  depth,
  collapsed,
  count,
  dropState,
  grip,
  onToggle,
}: {
  name: string
  depth: number
  collapsed: boolean
  count: number
  dropState?: FolderDropState
  grip?: TreeGrip
  onToggle?: () => void
}) {
  return (
    <div
      className={cn(
        'group/monitor flex min-h-11 items-center gap-1.5 border-t border-border bg-muted/40 px-3 py-1.5 transition-colors first:border-t-0 @3xl/main:px-4',
        dropState === 'into' && 'bg-primary/10 ring-1 ring-inset ring-primary/40',
        dropState === 'refused' && 'cursor-not-allowed bg-destructive/10 ring-1 ring-inset ring-destructive/40'
      )}
    >
      <div className="flex min-w-0 items-center gap-1.5" style={{ paddingLeft: depth * 20 }}>
        {grip && <RowGrip grip={grip} hoverGroup="monitor" />}
        {onToggle ? (
          <button
            type="button"
            onClick={onToggle}
            aria-expanded={!collapsed}
            aria-label={`${collapsed ? 'Open' : 'Fold away'} ${name}`}
            className="flex shrink-0 cursor-pointer rounded p-0.5 text-muted-foreground hover:text-foreground"
          >
            <ChevronDown size={16} strokeWidth={1.75} aria-hidden="true" className={cn('transition-transform motion-reduce:transition-none', collapsed && '-rotate-90')} />
          </button>
        ) : null}
        <Folder size={16} strokeWidth={1.75} aria-hidden="true" className="shrink-0 text-muted-foreground" />
        <span className="min-w-0 truncate text-sm font-medium text-foreground">{name}</span>
        <span className="shrink-0 font-mono text-[11px] tabular-nums text-muted-foreground">{count}</span>
      </div>
    </div>
  )
}

/**
 * Blacklist checks, in a section of their own: they are about the reputation
 * of what mail is sent from, not about uptime or latency. One row for each,
 * which opens to where it is listed and how to ask for removal.
 */
export function BlacklistsPage({ targets, groupOrders, onArrange, latest, loading, readOnly, checking, onAdd, onCheckNow, onOpen, actions }: BlacklistsPageProps) {
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set())
  const [query, setQuery] = useState('')
  const snds = useSndsSetup()
  const { notify } = useToast()

  // The checks in their groups: only the groups that hold one, which can be dragged about
  // as on the Monitors page. What is on screen runs ahead of what is saved while one is held.
  const saved = useMemo(() => buildSidebarLayout(targets, groupOrders), [targets, groupOrders])
  const [layout, setLayout] = useState<SidebarLayout>(saved)
  const [syncedFrom, setSyncedFrom] = useState(saved)
  const [holding, setHolding] = useState(false)
  if (syncedFrom !== saved && !holding) {
    setSyncedFrom(saved)
    setLayout(saved)
  }
  const [folded, setFolded] = useState<ReadonlySet<string>>(new Set())
  const byId = useMemo(() => new Map(targets.map(target => [target.id, target])), [targets])
  const refuseMove = useCallback(
    (_reason: MoveRefusal, name: string, parent: string) =>
      notify({ tone: 'warning', title: `A group named ${name} is already there`, detail: parent ? `In ${groupLabel(parent)}.` : 'At the top level.' }),
    [notify]
  )
  const needle = query.trim().toLowerCase()
  const shown = needle
    ? targets.filter(target =>
        [target.name, target.host, target.group ?? '', ...Object.values(latest[target.id]?.details?.blacklist?.names ?? {})].some(text => text.toLowerCase().includes(needle))
      )
    : targets
  const toggle = (id: string) =>
    setOpen(held => {
      const next = new Set(held)
      if (!next.delete(id)) next.add(id)
      return next
    })

  /** One check's row, which opens to where it is listed. `indent` is how far in its group sits it, in pixels. */
  const renderCheck = (target: Target, indent: number, grip?: TreeGrip) => {
        const reading = latest[target.id]
        const standing = blacklistStanding(reading?.details?.blacklist)
        const paused = target.status === 'paused'
        const expanded = open.has(target.id)
        const panelId = `blacklist-${target.id}`
        const blacklist = reading?.details?.blacklist
        const asked = resultsOf(blacklist).length
        const listedLists = listsListing(blacklist)
        const items = blacklistItems(target.host)
        const first = items.slice(0, 3)
        const named = first.flatMap(item => (blacklist?.names?.[item] ? [{ item, name: blacklist.names[item] }] : []))
        const running = checking.has(target.id)
        return (
          <div className={cn(target.deleting && 'pointer-events-none opacity-50 grayscale')} aria-busy={target.deleting || undefined}>
            <div className="group/monitor flex flex-wrap items-center gap-x-4 gap-y-2 px-3 py-3 @3xl/main:px-4" style={{ marginLeft: indent }}>
          {grip && <RowGrip grip={grip} hoverGroup="monitor" />}
              <button
                type="button"
                onClick={() => toggle(target.id)}
                aria-expanded={expanded}
                aria-controls={panelId}
                className="flex min-w-0 flex-1 basis-56 cursor-pointer items-center gap-2.5 rounded-xl text-left outline-none focus-visible:ring-2 focus-visible:ring-(--focus-color)"
              >
                <ChevronDown
                  size={16}
                  strokeWidth={1.75}
                  aria-hidden="true"
                  className={cn('shrink-0 text-muted-foreground transition-transform', !expanded && '-rotate-90')}
                />
                <span className="min-w-0">
                  <span className="block truncate font-medium text-foreground"><Masked text value={target.name} /></span>
                  <span className="block truncate font-mono text-xs text-muted-foreground">
                    {first.map((item, index) => (
                      <Fragment key={item}>
                        {index > 0 && ', '}
                        <Masked value={item} />
                      </Fragment>
                    ))}
                    {items.length > first.length && ` +${items.length - first.length} more`}
                  </span>
                  {named.length > 0 && (
                    <span className="block truncate text-xs text-muted-foreground">
                      {named.map(({ item, name }, index) => (
                        <Fragment key={item}>
                          {index > 0 && ', '}
                          {/^[\d.:a-f]+$/i.test(name) ? `resolves to ${name}` : <Masked value={name} />}
                        </Fragment>
                      ))}
                    </span>
                  )}
                  {target.group && <span className="block truncate text-xs text-muted-foreground">{target.group}</span>}
                </span>
              </button>

              <div className="flex w-36 items-center gap-2">
                <Badge size="sm" tone={STANDING_TONE[standing.state]} icon={<span className="size-1.5 rounded-full bg-current" />}>
                  {standing.label}
                </Badge>
                {paused && <Badge size="sm">Paused</Badge>}
              </div>

              <p
                className="w-24 text-sm tabular-nums"
                title={asked === 0 ? undefined : `Listed on ${listedLists} of ${asked} lists`}
                style={{ color: listedLists > 0 ? 'var(--danger)' : undefined }}
              >
                {asked === 0 ? '' : <><span className={listedLists > 0 ? 'font-medium' : 'text-muted-foreground'}>{listedLists}</span><span className="text-muted-foreground">/{asked}</span></>}
              </p>

              <p className="flex w-32 items-center gap-1.5 text-xs text-muted-foreground tabular-nums" aria-live="polite">
                {running ? (
                  <>
                    <LoaderCircle {...ICON} size={14} className="animate-spin motion-reduce:animate-none" />
                    Checking…
                  </>
                ) : reading ? (
                  <>Checked <LastCheck at={reading.timestamp} /></>
                ) : (
                  'Not checked'
                )}
              </p>

              <div className="flex items-center gap-1">
                {!readOnly && (
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    loading={checking.has(target.id)}
                    disabled={checking.has(target.id) || paused || target.deleting}
                    onClick={() => onCheckNow(target.id)}
                  >
                    <RefreshCw {...ICON} />
                    Check now
                  </Button>
                )}
                <RowMenu label={`Actions for ${target.name}`} items={monitorMenuItems(target, { ...actions, open: onOpen })} />
              </div>
            </div>

            {expanded && (
              <div id={panelId} className="border-t border-border bg-background px-3 py-4 @3xl/main:px-4">
                <BlacklistPanel targetId={target.id} host={target.host} latest={reading} statistics={null} points={[]} config={target.probeConfig} compact />
              </div>
            )}
          </div>
        )
  }

  const addButton = readOnly ? null : (
    <span className={PANE_ACTION}>
      <Button type="button" variant="secondary" size="sm" className="w-full" onClick={onAdd}>
        <Plus {...ICON} />
        Add blacklist check
      </Button>
    </span>
  )

  return (
    <div className={PANE}>
      <header className={PANE_HEADER}>
        <div className="min-w-0">
          <h1 className={PANE_TITLE}>Blacklists</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Are your mail servers or domains on a spam blocklist? Each check asks public lists every few hours.
          </p>
        </div>
        <div className={PANE_ACTIONS}>{addButton}</div>
      </header>

      {targets.length > 0 && !loading && snds.configured === false && (
        <p className="flex flex-wrap items-center gap-x-1 text-sm text-muted-foreground">
          Microsoft SNDS not set up · <AddSndsKey canAdd={snds.canAdd} variant="ghost" />
        </p>
      )}

      {targets.length > 0 && !loading && (
        <div className="max-w-md">
          <SearchField label="Search blacklist checks" placeholder="Search by name, address, reverse DNS or group" value={query} onValueChange={setQuery} />
        </div>
      )}

      <section className="overflow-hidden rounded-3xl border border-border bg-card text-foreground" aria-label="Blacklist checks">
        {loading ? (
          <p className="p-6 text-sm text-muted-foreground" role="status">Loading</p>
        ) : targets.length === 0 ? (
          <div className="p-6">
            <EmptyScreen
              art="blacklists"
              title="No blacklist checks yet"
              description={
                readOnly
                  ? 'An admin or editor can add blacklist checks. Until then nothing is being checked.'
                  : 'A blacklist check asks public spam blocklists whether an IP address, a range of up to 256 addresses or a domain is listed, so you hear that mail from it is being refused before your users do.'
              }
              action={
                readOnly ? undefined : (
                  <Button type="button" onClick={onAdd}>
                    <Plus {...ICON} />
                    Add blacklist check
                  </Button>
                )
              }
              guide="/docs/blacklists"
            />
          </div>
        ) : (
          <SearchResults query={needle}>
          {needle ? (
            // Out of the tree: a plain list of what matches, nothing to drag.
            <div>
              {shown.map((target, index) => (
                <div key={target.id} className={cn(index > 0 && 'border-t border-border')}>{renderCheck(target, 0)}</div>
              ))}
            </div>
          ) : (
            <ReorderableTree
              layout={layout}
              onLayoutChange={setLayout}
              onMove={onArrange}
              onRefuse={refuseMove}
              onDraggingChange={setHolding}
              collapsed={folded}
              onOpen={group => setFolded(held => new Set([...held].filter(each => each !== group)))}
              disabled={readOnly}
              nameOfMonitor={id => byId.get(id)?.name ?? id}
              renderFolder={({ path, name, depth, collapsed, grip, dropState }) => (
                <FolderRow
                  name={name}
                  depth={depth}
                  collapsed={collapsed}
                  count={targetsWithin(layout, path).length}
                  dropState={dropState}
                  grip={grip}
                  onToggle={() =>
                    setFolded(held => {
                      const next = new Set(held)
                      if (!next.delete(path)) next.add(path)
                      return next
                    })
                  }
                />
              )}
              renderUngrouped={({ dropState }) => (
                <FolderRow name="Ungrouped" depth={0} collapsed={false} count={(layout.items[UNGROUPED] ?? []).length} dropState={dropState} />
              )}
              renderLeaf={({ id, depth, grip }) => {
                const target = byId.get(id)
                return target ? renderCheck(target, depth * 20, grip) : null
              }}
              renderEmpty={(_group, depth) => (
                <p className="border-t border-border py-3 pr-3 text-xs text-muted-foreground" style={{ paddingLeft: 48 + depth * 20 }}>Empty</p>
              )}
            />
          )}
          {shown.length === 0 && <EmptyScreen compact art="search" title="No blacklist checks match" description="Try another address or domain, or clear the search." action={<Button type="button" variant="secondary" size="sm" onClick={() => setQuery('')}>Clear search and filters</Button>} />}
          </SearchResults>
        )}
      </section>
    </div>
  )
}
