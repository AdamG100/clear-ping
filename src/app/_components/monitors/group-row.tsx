'use client'

import { motion, useReducedMotion } from 'motion/react'
import { ChevronDown, ChartLine, Folder, FolderPlus, Pencil, Plus, Share2, ArrowUp, ArrowDown } from 'lucide-react'
import { Checkbox } from '@/components/arc/checkbox/checkbox'
import type { DropdownItem } from '@/components/arc/dropdown-menu/dropdown-menu'
import { Tooltip } from '@/components/arc/tooltip/tooltip'
import { motionTokens } from '@/components/arc/lib/motion-tokens'
import type { FolderDropState, TreeGrip } from '@/components/reorderable-tree'
import { expiryText, SOON_DAYS } from '@/lib/targets/expiry'
import { groupStanding, groupUptime, nextToExpire } from '@/lib/targets/group-standing'
import { tellsExpiry } from '@/lib/targets/kinds'
import { uptimeText, uptimeTone } from '@/lib/targets/uptime'
import { cn } from '@/lib/utils'
import type { Target } from '@/types/probe'
import { useMask } from '../privacy/use-privacy'
import { dateOf, expiryTone } from '../targets/expiry-term'
import { ROW_GRID, SHOW_FROM_2XL, SHOW_FROM_4XL } from './columns'
import { RightClickMenu } from './menu'
import { RowGrip } from './row-grip'
import { RowMenu } from './row-menu'
import { Pill } from './status-pill'

const ICON = { size: 16, strokeWidth: 1.75, 'aria-hidden': true } as const

/** What can be done to a group from its row. Each is left out where it cannot be done, or the account may not. */
export interface GroupActions {
  compare?: (group: string) => void
  addMonitor?: (group: string) => void
  addGroupInside?: (group: string) => void
  edit?: (group: string) => void
  share?: (group: string) => void
  /** Move it up or down among the groups beside it. Each is absent at the end it cannot go. */
  moveUp?: (group: string) => void
  moveDown?: (group: string) => void
}

/** The menu of a group, shared by the group's row and anything else that offers the same. */
export function groupMenuItems(group: string, members: number, actions: GroupActions): DropdownItem[] {
  const items: (DropdownItem | false | undefined)[] = [
    actions.compare && members > 1 && { label: 'Compare monitors', icon: <ChartLine {...ICON} />, onSelect: () => actions.compare?.(group) },
    actions.addMonitor && { label: 'Add monitor here', icon: <Plus {...ICON} />, onSelect: () => actions.addMonitor?.(group) },
    actions.addGroupInside && { label: 'New group inside', icon: <FolderPlus {...ICON} />, onSelect: () => actions.addGroupInside?.(group) },
    actions.share && members > 0 && { label: 'Share', icon: <Share2 {...ICON} />, onSelect: () => actions.share?.(group) },
    actions.moveUp && { label: 'Move up', icon: <ArrowUp {...ICON} />, separatorBefore: true, onSelect: () => actions.moveUp?.(group) },
    actions.moveDown && { label: 'Move down', icon: <ArrowDown {...ICON} />, onSelect: () => actions.moveDown?.(group) },
    actions.edit && { label: 'Rename, move or delete', icon: <Pencil {...ICON} />, separatorBefore: !actions.moveUp && !actions.moveDown, onSelect: () => actions.edit?.(group) },
  ]
  return items.filter((item): item is DropdownItem => !!item)
}

interface GroupRowProps {
  group: string
  /** What it is called on its row: its own name in the tree, its whole path out of it. */
  label: string
  depth: number
  members: number
  /** Every monitor in it and in the groups inside it: what its status and figures are worked out from. */
  targets: Target[]
  /** A monitor's uptime over the last day, or null where it was not measured. */
  uptimeOf: (id: string) => number | null
  collapsed: boolean
  /** Whether what is in it, and in the groups inside it, is ticked: all, some or none. */
  ticked: boolean | 'indeterminate'
  /** Something dragged is over it and would go into it, or is not allowed to. */
  dropState?: FolderDropState
  /** What moves the group: left out where it cannot be moved. */
  grip?: TreeGrip
  /** Left out where it is not a group of its own: the Ungrouped list. */
  actions?: GroupActions
  onToggleCollapse: (group: string) => void
  onToggleTicked: (group: string, ticked: boolean) => void
}

/**
 * A group as a header row of the table: fold it away or open it, tick all it
 * holds, open it as one chart, and the menu of what else can be done to it.
 * Its cells say how all of it stands, so a fold hides no trouble.
 */
export function GroupRow({ group, label, depth, members, targets, uptimeOf, collapsed, ticked, dropState, grip, actions, onToggleCollapse, onToggleTicked }: GroupRowProps) {
  const mask = useMask()
  const standing = groupStanding(targets)
  const uptime = groupUptime(targets, uptimeOf)
  const next = nextToExpire(targets)
  // A group of only domains and certificates has no uptime: its columns hold what runs out next, as theirs do.
  const onlyExpiry = targets.length > 0 && targets.every(tellsExpiry)
  const nextSoon = next && next.expiry!.daysLeft! < SOON_DAYS ? next : undefined
  const nextTitle = next && `Next to expire: ${mask.text(next.name)}, ${dateOf(next.expiry!.expiresAt!)}`
  const reduced = useReducedMotion()
  // Several monitors open as one chart; a group of one has nothing to compare, so its name only folds it.
  const opensChart = !!actions?.compare && members > 1
  const nameClass = 'min-w-0 truncate text-left text-sm font-medium text-foreground'
  const items = actions ? groupMenuItems(group, members, actions) : []

  const row = (
    <div
      role="row"
      data-group-header={group}
      className={cn(
        ROW_GRID,
        'group/group min-h-11 border-t border-border bg-muted/40 py-1.5 transition-colors',
        // A top-level group is told from the last row of the one above it by a stronger line.
        depth === 0 && 'border-t-2',
        dropState === 'into' && 'bg-primary/10 ring-1 ring-inset ring-primary/40',
        dropState === 'refused' && 'cursor-not-allowed bg-destructive/10 ring-1 ring-inset ring-destructive/40'
      )}
    >
      <div role="cell">
        {members > 0 && (
          <Checkbox checked={ticked} onCheckedChange={next => onToggleTicked(group, next === true)} aria-label={`Select every monitor in ${label}`} />
        )}
      </div>
      <div role="cell" className="flex min-w-0 items-center gap-1.5" style={{ paddingLeft: depth * 20 }}>
        {grip && <RowGrip grip={grip} hoverGroup="group" />}
        <button
          type="button"
          onClick={() => onToggleCollapse(group)}
          aria-expanded={!collapsed}
          aria-label={`${collapsed ? 'Open' : 'Fold away'} ${label}`}
          className="flex shrink-0 cursor-pointer rounded p-0.5 text-muted-foreground hover:text-foreground"
        >
          <motion.span
            className="flex"
            initial={false}
            animate={{ rotate: collapsed ? -90 : 0 }}
            transition={reduced ? { duration: 0 } : motionTokens.spring.smooth}
          >
            <ChevronDown size={16} strokeWidth={1.75} aria-hidden="true" />
          </motion.span>
        </button>
        <Folder size={16} strokeWidth={1.75} aria-hidden="true" className="shrink-0 text-muted-foreground" />
        {opensChart ? (
          <button type="button" onClick={() => actions?.compare?.(group)} className={cn(nameClass, 'cursor-pointer hover:underline')} title="Show every monitor in this group side by side">
            {label}
          </button>
        ) : (
          <button type="button" onClick={() => onToggleCollapse(group)} className={cn(nameClass, 'cursor-pointer')}>
            {label}
          </button>
        )}
        <span className="shrink-0 font-mono text-[11px] tabular-nums text-muted-foreground">{members}</span>
        {members === 0 && <span className="hidden shrink-0 text-xs text-muted-foreground @md/main:inline">No monitors yet</span>}
      </div>
      <div role="cell" className="flex">
        {standing.label &&
          (standing.detail ? (
            <Tooltip content={standing.detail}>
              <span className="flex"><Pill label={standing.label} tone={standing.tone} /></span>
            </Tooltip>
          ) : (
            <Pill label={standing.label} tone={standing.tone} />
          ))}
      </div>
      {onlyExpiry ? (
        <>
          <div role="cell" className={cn(SHOW_FROM_2XL, 'truncate text-sm tabular-nums')} style={next && { color: expiryTone(next) }} title={nextTitle}>
            {next && expiryText(next.expiry)}
          </div>
          <div role="cell" className={cn(SHOW_FROM_4XL, 'truncate text-sm tabular-nums text-muted-foreground')}>
            {next?.expiry?.expiresAt !== undefined && dateOf(next.expiry.expiresAt)}
          </div>
        </>
      ) : (
        <>
          <div role="cell" className={cn(SHOW_FROM_2XL, 'text-sm tabular-nums', uptimeTone(uptime))} title="The average of its monitors, without domains and certificates">
            {uptime !== null && uptimeText(uptime)}
          </div>
          {/* No average response: a router and a website have nothing to average. Only what is about to run out. */}
          <div role="cell" className={cn(SHOW_FROM_4XL, 'truncate text-sm tabular-nums')} style={nextSoon && { color: expiryTone(nextSoon) }} title={nextSoon && nextTitle}>
            {nextSoon && expiryText(nextSoon.expiry)}
          </div>
        </>
      )}
      {/* Nor is a group measured at an interval: those cells are empty, so the menu stays at the end. */}
      <div role="cell" className="hidden @4xl/main:block" />
      <div role="cell" className="hidden @4xl/main:block" />
      <div role="cell">{actions && <RowMenu label={`Actions for the group ${label}`} items={items} />}</div>
    </div>
  )

  // A right-click on the row opens the same menu as its "…".
  return <RightClickMenu label={`Actions for the group ${label}`} items={items}>{row}</RightClickMenu>
}
