'use client'

import { memo, type CSSProperties } from 'react'
import { Activity } from 'lucide-react'
import { Checkbox } from '@/components/arc/checkbox/checkbox'
import { Tooltip } from '@/components/arc/tooltip/tooltip'
import { useToast } from '@/components/notifications'
import type { TreeGrip } from '@/components/reorderable-tree'
import { copyText } from '@/lib/clipboard'
import { periodOf } from '@/lib/heartbeat/timing'
import { targetAddressLabel } from '@/lib/probes/config'
import { addressFamilyFor, isDualStack } from '@/lib/probes/host'
import { expiryText } from '@/lib/targets/expiry'
import { kindOfProbe, tellsExpiry } from '@/lib/targets/kinds'
import { formatInterval, runText } from '@/lib/targets/monitor-state'
import { probeIdsOf } from '@/lib/targets/probes'
import { uptimeText, uptimeTone } from '@/lib/targets/uptime'
import { cn } from '@/lib/utils'
import type { OverviewTarget } from '@/types/overview'
import type { SparklinePoint, Target } from '@/types/probe'
import { Masked } from '../privacy/masked'
import { DualStackBadge, Ipv6Badge } from '../targets/target-badges'
import { dateOf, expiryTone } from '../targets/expiry-term'
import { ProbeCount } from '../targets/probed-from'
import { KIND_ICON } from './kind-icon'
import { ROW_GRID, SHOW_FROM_2XL, SHOW_FROM_4XL } from './columns'
import { LastCheck } from './last-check'
import { monitorMenuItems, RightClickMenu, type MonitorActions } from './menu'
import { RowGrip } from './row-grip'
import { RowMenu } from './row-menu'
import { Sparkline } from './sparkline'
import { StatusPill } from './status-pill'

const ICON = { size: 16, strokeWidth: 1.75, 'aria-hidden': true } as const

export interface MonitorRowProps {
  target: Target
  /** The last day of it, from the overview: uptime and response. */
  day?: OverviewTarget
  trace?: SparklinePoint[]
  checked: boolean
  onCheckedChange?: (id: string, checked: boolean) => void
  /** How far in the group's depth sets it: the monitor's own indent, in pixels. */
  indent?: number
  actions: MonitorActions
  /** What makes the grip on its left move the row, where it can be moved (see the reorderable tree). */
  grip?: TreeGrip
}

const measured = (day?: OverviewTarget) => (day && day.probes > 0 ? day.uptimePercent : null)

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
  actions,
  grip,
}: MonitorRowProps) {
  const { notify, reportError } = useToast()
  const paused = target.status === 'paused'
  const deleting = target.deleting === true
  const address = targetAddressLabel(target)
  const dualStack = isDualStack(target.host, target.ipVersion)
  const usesIpv6 = addressFamilyFor(target.host, target.ipVersion) === 6
  const Kind = KIND_ICON[kindOfProbe(target.probeType, target.probeConfig)] ?? Activity
  const expires = tellsExpiry(target)
  const expiryColor = { color: expiryTone(target) }
  const draggable = !deleting && grip !== undefined

  // The domain or address itself, not the URL or port around it.
  const copyAddress = () =>
    copyText(target.host).then(
      () => notify({ tone: 'success', title: 'Copied', detail: target.host }),
      error => reportError('Could not copy the address', error)
    )

  const items = monitorMenuItems(target, { ...actions, copyAddress })

  const row = (
    <div
      role="row"
      tabIndex={deleting ? -1 : 0}
      aria-selected={checked}
      aria-busy={deleting || undefined}
      onClick={() => actions.open?.(target.id)}
      onKeyDown={event => {
        // Only a key pressed on the row itself: one pressed on a control in it is that control's.
        if (event.target !== event.currentTarget) return
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault()
          actions.open?.(target.id)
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
        {onCheckedChange && !deleting && (
          <Checkbox checked={checked} onCheckedChange={next => onCheckedChange(target.id, next === true)} aria-label={`Select ${target.name}`} />
        )}
      </div>

      <div role="cell" className="flex min-w-0 items-center gap-2.5 pl-[calc(var(--indent)/2)] @md/main:pl-(--indent)" style={{ '--indent': `${indent}px` } as CSSProperties}>
        {draggable && grip && <RowGrip grip={grip} hoverGroup="monitor" />}
        <span
          className={cn(
            'hidden size-9 shrink-0 items-center justify-center rounded-xl @md/main:flex',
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

      <div role="cell" className="flex flex-col items-start gap-0.5">
        <StatusPill target={target} />
        {/* With no room for its own column, the days left go under the status. */}
        {expires && target.expiry && !target.expiry.unregistered && (
          <span className="text-[11px] tabular-nums @2xl/main:hidden" style={expiryColor}>{expiryText(target.expiry)}</span>
        )}
      </div>

      {expires ? (
        // Its uptime would only be how often the check got an answer: when it runs out is what it is watched for.
        <>
          <div role="cell" className={cn(SHOW_FROM_2XL, 'truncate text-sm tabular-nums')} style={expiryColor}>
            {expiryText(target.expiry)}
          </div>
          <div role="cell" className={cn(SHOW_FROM_4XL, 'truncate text-sm tabular-nums text-muted-foreground')}>
            {target.expiry?.expiresAt !== undefined ? dateOf(target.expiry.expiresAt) : '—'}
          </div>
        </>
      ) : (
        <>
          <div role="cell" className={cn(SHOW_FROM_2XL, 'text-sm tabular-nums', paused ? 'text-muted-foreground' : uptimeTone(measured(day)))}>
            {uptimeText(measured(day))}
          </div>

          <div role="cell" className={cn(SHOW_FROM_4XL, 'min-w-0')}>
            {target.probeType === 'heartbeat' ? (
              <span className="text-sm tabular-nums text-muted-foreground">{runText(target.lastRun)}</span>
            ) : (
              <div className="flex items-center gap-2 text-sm tabular-nums text-foreground">
                <span className="w-14 shrink-0">{responseText(day)}</span>
                <Sparkline points={trace ?? []} width={44} height={16} muted={paused} />
              </div>
            )}
          </div>
        </>
      )}

      <div role="cell" className={cn(SHOW_FROM_4XL, 'text-sm tabular-nums text-muted-foreground')}>
        {/* A job is expected as often as it runs, whatever interval is kept with it. */}
        {formatInterval(target.probeType === 'heartbeat' ? periodOf(target.probeConfig) : target.interval)}
      </div>

      <div role="cell" className={cn(SHOW_FROM_4XL, 'truncate text-sm text-muted-foreground')}>
        {paused ? '—' : <LastCheck at={target.lastCheck} />}
      </div>

      <div role="cell">{!deleting && <RowMenu label={`Actions for ${target.name}`} items={items} />}</div>
    </div>
  )

  // A right-click on the row opens the same menu as its "…".
  if (deleting) return row
  return <RightClickMenu label={`Actions for ${target.name}`} items={items}>{row}</RightClickMenu>
})
