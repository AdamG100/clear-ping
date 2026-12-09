'use client'

import { useMemo, useState } from 'react'
import { CircleX, History, Pencil, Send, Trash2 } from 'lucide-react'
import { Button } from '@/components/arc/button/button'
import { Dialog, DialogContent } from '@/components/arc/dialog/dialog'
import type { DropdownItem } from '@/components/arc/dropdown-menu/dropdown-menu'
import { SearchField } from '@/components/arc/search-field/search-field'
import SegmentedControl from '@/components/arc/segmented-control/segmented-control'
import { Switch } from '@/components/arc/switch/switch'
import { Tooltip } from '@/components/arc/tooltip/tooltip'
import { SearchResults } from '@/components/search-results'
import { alertTitle } from '@/lib/alerts/delivery'
import { describeRule } from '@/lib/alerts/describe'
import { serviceNames, serviceTitles } from '@/lib/alerts/sentence'
import { formatInZone } from '@/lib/time-zone'
import { cn } from '@/lib/utils'
import type { Target } from '@/types/probe'
import { LastCheck } from '../monitors/last-check'
import { Pill } from '../monitors/status-pill'
import { RowMenu } from '../monitors/row-menu'
import { Masked } from '../privacy/masked'
import { COLUMN_TITLE, PANEL, PANEL_INSET } from '../overview/panel'
import { ICON, plural } from '../overview/text'
import type { AlertResponse } from './alerts-view'
import { EmptyScreen } from '@/components/empty-screen'

/** What an alert is doing: firing on some monitors, on and quiet, or muted. */
type AlertStanding = 'firing' | 'ok' | 'muted'
type AlertFilter = 'all' | AlertStanding

const FILTERS: { value: AlertFilter; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'firing', label: 'Firing' },
  { value: 'ok', label: 'OK' },
  { value: 'muted', label: 'Muted' },
]

const firingOn = (alert: AlertResponse) => (alert.enabled ? alert.targets.filter(entry => entry.state === 'firing') : [])

function standingOf(alert: AlertResponse): AlertStanding {
  if (!alert.enabled) return 'muted'
  return firingOn(alert).length > 0 ? 'firing' : 'ok'
}

const PILL = {
  firing: { label: 'Firing', tone: 'danger' },
  ok: { label: 'OK', tone: 'success' },
  muted: { label: 'Muted', tone: 'neutral' },
} as const

/**
 * The columns of the table, drawn as a grid so its header and rows line up.
 * Narrow, a row is the alert, its state, its switch and its menu; with room it
 * adds how many monitors it covers and where it goes, and with more, when it
 * last fired.
 */
const ROW_GRID =
  'grid items-center gap-x-3 px-3 @3xl/main:px-4 grid-cols-[minmax(0,1fr)_4.75rem_2.75rem_2rem] ' +
  '@2xl/main:grid-cols-[5.5rem_minmax(0,1fr)_minmax(0,8rem)_minmax(0,9rem)_2.75rem_2rem] ' +
  '@4xl/main:grid-cols-[5.5rem_minmax(0,1fr)_minmax(0,8rem)_minmax(0,11rem)_7rem_2.75rem_2rem]'

const FROM_2XL = 'hidden @2xl/main:block'
const FROM_4XL = 'hidden @4xl/main:block'

/**
 * First on the page while anything fires, in the style of the Overview's
 * status panel: how many, which monitors, and since when.
 */
function FiringPanel({ alerts, targets, onSelectTarget }: { alerts: AlertResponse[]; targets: Map<string, Target>; onSelectTarget: (id: string) => void }) {
  const firing = alerts.filter(alert => standingOf(alert) === 'firing')
  const involved = new Map<string, { name: string; at: number | null }>()
  for (const alert of firing) {
    for (const entry of firingOn(alert)) {
      const target = targets.get(entry.targetId)
      if (!target) continue
      const at = entry.lastFiredAt ? new Date(entry.lastFiredAt).getTime() : null
      const known = involved.get(entry.targetId)
      if (!known || (at !== null && (known.at === null || at < known.at))) involved.set(entry.targetId, { name: target.name, at })
    }
  }
  const monitors = [...involved.entries()]
  const started = monitors.map(([, each]) => each.at).filter((at): at is number => at !== null)
  const since = started.length > 0 ? Math.min(...started) : null
  return (
    <section className={PANEL} aria-label="Firing now">
      <div className={cn(PANEL_INSET, 'flex items-start gap-3 py-3 @3xl/main:py-4')} role="status">
        <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-destructive/15 text-destructive">
          <CircleX {...ICON} />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-medium text-foreground">{plural(firing.length, 'alert')} firing</p>
          <p className="text-sm text-muted-foreground">
            {monitors.length > 0 ? (
              <>
                {plural(monitors.length, 'monitor')} affected
                {since !== null && (
                  <>
                    , the longest since{' '}
                    <span className="tabular-nums">
                      {formatInZone(since, undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}
                    </span>{' '}
                    (<LastCheck at={since} />)
                  </>
                )}
                .
              </>
            ) : (
              'Open an alert to see where.'
            )}
          </p>
          {monitors.length > 0 && (
            <div className="mt-2 flex flex-wrap gap-1.5">
              {monitors.slice(0, 8).map(([id, each]) => (
                <Button key={id} type="button" variant="danger" size="sm" onClick={() => onSelectTarget(id)} aria-label={`Open ${each.name}`}>
                  <Masked text value={each.name} />
                </Button>
              ))}
              {monitors.length > 8 && <span className="self-center text-xs text-muted-foreground">and {monitors.length - 8} more</span>}
            </div>
          )}
        </div>
      </div>
    </section>
  )
}

export interface AlertActions {
  open: (id: string) => void
  toggle: (alert: AlertResponse) => void
  test: (alert: AlertResponse) => void
  history: (alert: AlertResponse) => void
  remove: (alert: AlertResponse) => Promise<void>
}

function AlertRow({
  alert,
  targets,
  busy,
  readOnly,
  actions,
  onAskDelete,
}: {
  alert: AlertResponse
  targets: Map<string, Target>
  busy: boolean
  readOnly: boolean
  actions: AlertActions
  onAskDelete: (alert: AlertResponse) => void
}) {
  const title = alertTitle(alert)
  const standing = standingOf(alert)
  const firing = firingOn(alert).length
  const services = serviceTitles(alert.notifyUrls)
  const sentTo = services.length > 0 ? services.join(', ') : 'Shown here only'
  const monitors = plural(alert.targets.length, 'monitor')
  // One monitor, or one group and nothing else, is named: unnamed alerts on the same condition then tell apart.
  const groups = (alert.scope ?? []).filter(entry => entry.kind === 'group')
  const onlyMonitor = alert.targets.length === 1 && groups.length === 0 ? targets.get(alert.targets[0].targetId) : undefined
  const onlyGroup = alert.targets.length === 0 && groups.length === 1 && (alert.scope ?? []).length === 1 ? groups[0].ref : undefined
  const coversName = onlyMonitor?.name ?? onlyGroup
  const lastFired = alert.targets.reduce<number | null>((latest, entry) => {
    const at = entry.lastFiredAt ? new Date(entry.lastFiredAt).getTime() : null
    return at !== null && (latest === null || at > latest) ? at : latest
  }, null)
  // How serious it is sets the colour of Firing: Info is blue, Warning amber, and Critical (or nothing said) red.
  const pill = standing === 'firing' && alert.severity && alert.severity !== 'critical'
    ? { label: 'Firing', tone: alert.severity === 'info' ? ('info' as const) : ('warning' as const) }
    : PILL[standing]
  const muted = standing === 'muted'

  const items: DropdownItem[] = [
    { label: 'Edit', icon: <Pencil {...ICON} />, onSelect: () => actions.open(alert.id) },
    ...(alert.notifyUrls.length > 0 ? [{ label: 'Send test', icon: <Send {...ICON} />, onSelect: () => actions.test(alert) }] : []),
    { label: 'History', icon: <History {...ICON} />, onSelect: () => actions.history(alert) },
    { label: 'Delete', icon: <Trash2 {...ICON} />, destructive: true, separatorBefore: true, onSelect: () => onAskDelete(alert) },
  ]

  const pillCell = (
    <Tooltip content={standing === 'firing' ? `Firing on ${plural(firing, 'monitor')}` : standing === 'muted' ? 'Not checked and nothing sent' : `Watching ${monitors}, none past the line`}>
      <span className="flex">
        <Pill label={pill.label} tone={pill.tone} />
      </span>
    </Tooltip>
  )

  return (
    <div
      role="row"
      tabIndex={readOnly ? undefined : 0}
      onClick={readOnly ? undefined : () => actions.open(alert.id)}
      onKeyDown={
        readOnly
          ? undefined
          : event => {
              if (event.target !== event.currentTarget) return
              if (event.key === 'Enter' || event.key === ' ') {
                event.preventDefault()
                actions.open(alert.id)
              }
            }
      }
      aria-label={`${title}: ${pill.label}`}
      className={cn(
        ROW_GRID,
        'min-h-14 border-t border-border py-2 transition-colors',
        !readOnly && 'cursor-pointer hover:bg-sidebar-row-hover focus-visible:bg-sidebar-row-hover'
      )}
    >
      <div role="cell" className="order-2 @2xl/main:order-none">{pillCell}</div>

      <div role="cell" className={cn('order-1 min-w-0 @2xl/main:order-none', muted && 'opacity-60')}>
        <p className="line-clamp-2 text-sm font-medium text-foreground @2xl/main:line-clamp-1">{title}</p>
        <p className="line-clamp-2 text-xs text-muted-foreground @2xl/main:line-clamp-1" title={describeRule(alert)}>{describeRule(alert)}</p>
        <p className="truncate text-xs text-muted-foreground @2xl/main:hidden">{monitors}, {sentTo}</p>
      </div>

      <div role="cell" className={cn(FROM_2XL, 'truncate text-sm tabular-nums text-foreground', muted && 'opacity-60')} title={coversName ?? undefined}>
        {coversName ? <Masked text value={coversName} /> : monitors}
      </div>
      <div role="cell" className={cn(FROM_2XL, 'truncate text-sm text-muted-foreground', muted && 'opacity-60')} title={sentTo}>{sentTo}</div>
      <div role="cell" className={cn(FROM_4XL, 'truncate text-sm tabular-nums text-muted-foreground', muted && 'opacity-60')}>
        {lastFired === null ? 'Never' : <LastCheck at={lastFired} />}
      </div>

      <div role="cell" className="order-3 flex @2xl/main:order-none" onClick={event => event.stopPropagation()} onKeyDown={event => event.stopPropagation()}>
        {!readOnly && (
          <Tooltip content={alert.enabled ? 'Mute: stop judging and sending this alert' : 'Unmute'}>
            {/* The switch sits in an element of its own: the tooltip stamps its own data-state on its child, which would replace the switch's "checked" and with it the colour of its track. */}
            <span className="flex">
              <Switch
                checked={alert.enabled}
                disabled={busy}
                onCheckedChange={() => actions.toggle(alert)}
                aria-label={alert.enabled ? `Mute ${title}` : `Unmute ${title}`}
              />
            </span>
          </Tooltip>
        )}
      </div>
      <div role="cell" className="order-4 @2xl/main:order-none">
        {!readOnly && <RowMenu label={`Actions for ${title}`} items={items} />}
      </div>
    </div>
  )
}

/**
 * The alerts as one panel of rows, as the Monitors page lists monitors:
 * a toolbar, then a row for each with its state, what it watches for, how many
 * monitors, where it is sent and when it last fired.
 */
export function AlertList({
  alerts,
  targets,
  busyId,
  readOnly,
  actions,
  onSelectTarget,
}: {
  alerts: AlertResponse[]
  targets: Target[]
  busyId: string | null
  readOnly: boolean
  actions: AlertActions
  onSelectTarget: (id: string) => void
}) {
  const [search, setSearch] = useState('')
  const [filter, setFilter] = useState<AlertFilter>('all')
  const [deleting, setDeleting] = useState<AlertResponse | null>(null)
  const [removing, setRemoving] = useState(false)
  const targetsById = useMemo(() => new Map(targets.map(target => [target.id, target])), [targets])

  const counts = useMemo(() => {
    const result: Record<AlertFilter, number> = { all: alerts.length, firing: 0, ok: 0, muted: 0 }
    for (const alert of alerts) result[standingOf(alert)] += 1
    return result
  }, [alerts])

  const query = search.trim().toLowerCase()
  const shown = alerts.filter(alert => {
    if (filter !== 'all' && standingOf(alert) !== filter) return false
    if (!query) return true
    return [alertTitle(alert), describeRule(alert), ...serviceNames(alert.notifyUrls)].some(text => text.toLowerCase().includes(query))
  })

  const confirmDelete = async () => {
    if (!deleting) return
    setRemoving(true)
    try {
      await actions.remove(deleting)
      setDeleting(null)
    } catch {
      // The failure has been reported; the dialog stays so it can be tried again.
    } finally {
      setRemoving(false)
    }
  }

  return (
    <>
      {counts.firing > 0 && <FiringPanel alerts={alerts} targets={targetsById} onSelectTarget={onSelectTarget} />}

      <section className={PANEL} aria-label="Alerts">
        <div className="flex flex-col gap-3 p-3 @3xl/main:flex-row @3xl/main:items-center @3xl/main:p-4">
          <div className="min-w-0 flex-1 [&_label]:sr-only @3xl/main:max-w-sm">
            <SearchField label="Search alerts" placeholder="Search alerts…" value={search} onValueChange={setSearch} />
          </div>
          <div className="@3xl/main:ml-auto">
            <SegmentedControl
              label="Show"
              value={filter}
              onValueChange={value => setFilter(value as AlertFilter)}
              options={FILTERS.map(option => ({
                ...option,
                accessory: <span className="font-mono text-[11px] tabular-nums text-muted-foreground">{counts[option.value]}</span>,
              }))}
            />
          </div>
        </div>

        <div role="table" aria-label="Alerts">
          <div role="rowgroup">
            <div role="row" className={cn(ROW_GRID, COLUMN_TITLE, 'border-t border-border py-2')}>
              <div role="columnheader" className="order-2 @2xl/main:order-none">State</div>
              <div role="columnheader" className="order-1 @2xl/main:order-none">Alert</div>
              <div role="columnheader" className={cn(FROM_2XL, '')}>Covers</div>
              <div role="columnheader" className={cn(FROM_2XL, '')}>Sent to</div>
              <div role="columnheader" className={cn(FROM_4XL, '')}>Last fired</div>
              <div role="columnheader" className="order-3 @2xl/main:order-none"><span className="sr-only">Switch</span></div>
              <div role="columnheader" className="order-4 @2xl/main:order-none"><span className="sr-only">Actions</span></div>
            </div>
          </div>
          <SearchResults query={`${query}|${filter}`}>
            {shown.map(alert => (
              <AlertRow
                key={alert.id}
                alert={alert}
                targets={targetsById}
                busy={busyId === alert.id}
                readOnly={readOnly}
                actions={actions}
                onAskDelete={setDeleting}
              />
            ))}
            {shown.length === 0 && <div className="border-t border-border"><EmptyScreen compact art="search" title="No alerts match" description="Try another name, or clear the search and filters." action={<Button type="button" variant="secondary" size="sm" onClick={() => { setSearch(''); setFilter('all') }}>Clear search and filters</Button>} /></div>}
          </SearchResults>
        </div>
      </section>

      <Dialog open={deleting !== null} onOpenChange={open => { if (!open && !removing) setDeleting(null) }}>
        <DialogContent
          title={`Delete ${deleting ? alertTitle(deleting) : 'this alert'}?`}
          description="It stops watching its monitors, and its history goes with it. This cannot be undone."
        >
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" size="sm" disabled={removing} onClick={() => setDeleting(null)}>
              Cancel
            </Button>
            <Button type="button" variant="danger" size="sm" loading={removing} onClick={() => void confirmDelete()}>
              <Trash2 {...ICON} />
              Delete
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  )
}
