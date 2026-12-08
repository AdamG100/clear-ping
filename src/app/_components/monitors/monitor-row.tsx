'use client'

import { memo } from 'react'
import type { PointerEvent as ReactPointerEvent } from 'react'
import { Activity, Cable, ClipboardCopy, Copy, ExternalLink, Gamepad2, Globe, Network, Pause, Pencil, Play, Plug, Share2, Trash2, type LucideIcon } from 'lucide-react'
import { Checkbox } from '@/components/arc/checkbox/checkbox'
import { Tooltip } from '@/components/arc/tooltip/tooltip'
import { useToast } from '@/components/notifications'
import { copyText } from '@/lib/clipboard'
import { targetAddressLabel } from '@/lib/probes/config'
import { addressFamilyFor, isDualStack } from '@/lib/probes/host'
import { formatInterval } from '@/lib/targets/monitor-state'
import { probeIdsOf } from '@/lib/targets/probes'
import { cn } from '@/lib/utils'
import type { OverviewTarget } from '@/types/overview'
import type { ProbeType, SparklinePoint, Target } from '@/types/probe'
import { Masked } from '../privacy/masked'
import { DualStackBadge, Ipv6Badge } from '../targets/target-badges'
import { ProbeCount } from '../targets/probed-from'
import { ROW_GRID, SHOW_FROM_2XL, SHOW_FROM_4XL } from './columns'
import { LastCheck } from './last-check'
import { RowMenu } from './row-menu'
import { Sparkline } from './sparkline'
import { StatusPill } from './status-pill'

const KIND_ICON: Record<ProbeType, LucideIcon> = {
  ping: Activity,
  arp: Cable,
  dns: Network,
  tcp: Plug,
  game: Gamepad2,
  http: Globe,
}

const ICON = { size: 16, strokeWidth: 1.75, 'aria-hidden': true } as const

/** What can be done to a monitor from its row. Each is left out where the account may not do it. */
export interface MonitorActions {
  open: (id: string) => void
  edit?: (target: Target) => void
  duplicate?: (target: Target) => void
  share?: (target: Target) => void
  togglePaused?: (target: Target) => void
  remove?: (id: string) => void
}

export interface MonitorRowProps {
  target: Target
  /** The last day of it, from the overview: uptime and response. */
  day?: OverviewTarget
  trace?: SparklinePoint[]
  checked: boolean
  onCheckedChange?: (id: string, checked: boolean) => void
  /** How far in the group's depth sets it: the monitor's own indent, in pixels. */
  indent?: number
  /** The copy that follows the pointer during a drag: a picture of the row, not a second set of controls. */
  floating?: boolean
  actions: MonitorActions
  onHandlePointerDown?: (id: string, event: ReactPointerEvent<HTMLElement>) => void
}

function uptimeText(day?: OverviewTarget): string {
  if (!day || day.probes === 0) return '—'
  // Rounded down: 99.996 is not 100, and a day with an outage must not read as a perfect one.
  return `${Math.floor(day.uptimePercent * 100) / 100}%`
}

function uptimeTone(day?: OverviewTarget): string {
  if (!day || day.probes === 0) return 'text-muted-foreground'
  if (day.uptimePercent >= 99.5) return 'text-success'
  if (day.uptimePercent >= 95) return 'text-warning'
  return 'text-destructive'
}

function responseText(day?: OverviewTarget): string {
  const ms = day?.medianLatencyMs
  if (ms === null || ms === undefined) return '—'
  return `${ms < 10 ? Math.round(ms * 10) / 10 : Math.round(ms)} ms`
}

export const MonitorRow = memo(function MonitorRow({
  target,
  day,
  trace,
  checked,
  onCheckedChange,
  indent = 0,
  floating = false,
  actions,
  onHandlePointerDown,
}: MonitorRowProps) {
  const { notify, reportError } = useToast()
  const paused = target.status === 'paused'
  const deleting = target.deleting === true
  const address = targetAddressLabel(target)
  const dualStack = isDualStack(target.host, target.ipVersion)
  const usesIpv6 = addressFamilyFor(target.host, target.ipVersion) === 6
  const Kind = KIND_ICON[target.probeType] ?? Activity
  const draggable = !deleting && (floating || onHandlePointerDown !== undefined)

  // The domain or address itself, not the URL or port around it.
  const copyAddress = () =>
    copyText(target.host).then(
      () => notify({ tone: 'success', title: 'Copied', detail: target.host }),
      error => reportError('Could not copy the address', error)
    )

  const items = [
    { label: 'Open', icon: <ExternalLink {...ICON} />, onSelect: () => actions.open(target.id) },
    { label: 'Copy address', icon: <ClipboardCopy {...ICON} />, onSelect: copyAddress },
    actions.togglePaused && {
      label: paused ? 'Resume' : 'Pause',
      icon: paused ? <Play {...ICON} /> : <Pause {...ICON} />,
      onSelect: () => actions.togglePaused?.(target),
    },
    actions.edit && { label: 'Edit', icon: <Pencil {...ICON} />, onSelect: () => actions.edit?.(target) },
    actions.duplicate && { label: 'Duplicate', icon: <Copy {...ICON} />, onSelect: () => actions.duplicate?.(target) },
    actions.share && { label: 'Share', icon: <Share2 {...ICON} />, onSelect: () => actions.share?.(target) },
    actions.remove && {
      label: 'Delete',
      icon: <Trash2 {...ICON} />,
      destructive: true,
      separatorBefore: true,
      onSelect: () => actions.remove?.(target.id),
    },
  ].filter((item): item is Exclude<typeof item, false | undefined> => !!item)

  return (
    <div
      role="row"
      tabIndex={floating || deleting ? -1 : 0}
      aria-selected={checked}
      aria-busy={deleting || undefined}
      onClick={() => actions.open(target.id)}
      onKeyDown={event => {
        // Only a key pressed on the row itself: one pressed on a control in it is that control's.
        if (event.target !== event.currentTarget) return
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault()
          actions.open(target.id)
        }
      }}
      className={cn(
        ROW_GRID,
        'group/monitor relative min-h-14 cursor-pointer py-2 transition-colors',
        'hover:bg-sidebar-row-hover focus-visible:bg-sidebar-row-hover',
        checked && 'bg-primary/10 hover:bg-primary/15',
        deleting && 'pointer-events-none opacity-50 grayscale'
      )}
    >
      <div role="cell" onClick={event => event.stopPropagation()} onKeyDown={event => event.stopPropagation()}>
        {!floating && onCheckedChange && !deleting && (
          <Checkbox checked={checked} onCheckedChange={next => onCheckedChange(target.id, next === true)} aria-label={`Select ${target.name}`} />
        )}
      </div>

      <div role="cell" className="flex min-w-0 items-center gap-2.5" style={{ paddingLeft: indent }}>
        {draggable && (
          <button
            type="button"
            tabIndex={floating ? -1 : undefined}
            onPointerDown={event => onHandlePointerDown?.(target.id, event)}
            onClick={event => event.stopPropagation()}
            aria-label={`Drag to reorder ${target.name}`}
            className={cn(
              '-mr-1 shrink-0 cursor-grab touch-none p-0.5 transition-colors active:cursor-grabbing touch:px-1 touch:py-2',
              floating
                ? 'text-muted-foreground/70'
                : 'text-muted-foreground/0 hover:text-muted-foreground/70! group-hover/monitor:text-muted-foreground/40 touch:text-muted-foreground/40'
            )}
          >
            {/* The six dots as one path: a row has little room to spare for elements. */}
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={4} strokeLinecap="round" aria-hidden="true" className="h-3.5 w-3.5">
              <path d="M9 12h.01M9 5h.01M9 19h.01M15 12h.01M15 5h.01M15 19h.01" />
            </svg>
          </button>
        )}
        <span
          className={cn(
            'flex size-9 shrink-0 items-center justify-center rounded-xl',
            paused ? 'bg-muted text-muted-foreground' : 'bg-primary/15 text-primary'
          )}
        >
          <Kind {...ICON} />
        </span>
        <div className={cn('min-w-0 flex-1', paused && 'opacity-60')}>
          <div className="flex items-center gap-2">
            <span className={cn('min-w-0 truncate text-sm font-medium text-foreground', paused && 'line-through')}>
              <Masked text value={target.name} />
            </span>
            <ProbeCount count={probeIdsOf(target).length} />
          </div>
          <div className="flex items-center gap-2">
            <Tooltip side="bottom" content={<Masked text value={target.resolvedAddress ? `${address} → ${target.resolvedAddress}` : address} />}>
              <span className="min-w-0 truncate font-mono text-[11px] text-muted-foreground">
                <Masked text value={address} />
              </span>
            </Tooltip>
            {(dualStack || usesIpv6) && <span className="flex shrink-0">{dualStack ? <DualStackBadge /> : <Ipv6Badge />}</span>}
          </div>
        </div>
      </div>

      <div role="cell" className="flex">
        <StatusPill target={target} />
      </div>

      <div role="cell" className={cn(SHOW_FROM_2XL, 'text-sm tabular-nums', paused ? 'text-muted-foreground' : uptimeTone(day))}>
        {uptimeText(day)}
      </div>

      <div role="cell" className={cn(SHOW_FROM_4XL, 'min-w-0')}>
        <div className="flex items-center gap-2 text-sm tabular-nums text-foreground">
          <span className="w-14 shrink-0">{responseText(day)}</span>
          <Sparkline points={trace ?? []} width={44} height={16} muted={paused} />
        </div>
      </div>

      <div role="cell" className={cn(SHOW_FROM_4XL, 'text-sm tabular-nums text-muted-foreground')}>
        {formatInterval(target.interval)}
      </div>

      <div role="cell" className={cn(SHOW_FROM_4XL, 'truncate text-sm text-muted-foreground')}>
        {paused ? '—' : <LastCheck at={target.lastCheck} />}
      </div>

      <div role="cell">{!floating && !deleting && <RowMenu label={`Actions for ${target.name}`} items={items} />}</div>
    </div>
  )
})
