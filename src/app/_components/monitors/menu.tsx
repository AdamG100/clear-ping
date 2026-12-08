'use client'

import type { ReactNode } from 'react'
import { ClipboardCopy, Copy, ExternalLink, Pause, Pencil, Play, Share2, Trash2 } from 'lucide-react'
import { ContextMenu } from '@/components/arc/context-menu/context-menu'
import type { DropdownItem } from '@/components/arc/dropdown-menu/dropdown-menu'
import type { Target } from '@/types/probe'

const ICON = { size: 16, strokeWidth: 1.75, 'aria-hidden': true } as const

/** What can be done to a monitor wherever it is listed. Each is left out where the account may not do it, or where it makes no sense. */
export interface MonitorActions {
  /** Left out on the monitor's own page, which is already open. */
  open?: (id: string) => void
  copyAddress?: (target: Target) => void
  edit?: (target: Target) => void
  duplicate?: (target: Target) => void
  share?: (target: Target) => void
  togglePaused?: (target: Target) => void
  remove?: (id: string) => void
}

/**
 * Everything that can be done to a monitor, in the one order every menu of it
 * lists them: its row's "…", a right-click on it anywhere, its own page.
 */
export function monitorMenuItems(target: Target, actions: MonitorActions): DropdownItem[] {
  const paused = target.status === 'paused'
  // A cron job has no address to copy: its host is only a name to file it under.
  const copyAddress = target.probeType === 'heartbeat' ? undefined : actions.copyAddress
  const items: (DropdownItem | false | undefined)[] = [
    actions.open && { label: 'Open', icon: <ExternalLink {...ICON} />, onSelect: () => actions.open?.(target.id) },
    actions.edit && { label: 'Edit', icon: <Pencil {...ICON} />, onSelect: () => actions.edit?.(target) },
    actions.duplicate && { label: 'Duplicate', icon: <Copy {...ICON} />, onSelect: () => actions.duplicate?.(target) },
    copyAddress && { label: 'Copy address', icon: <ClipboardCopy {...ICON} />, onSelect: () => copyAddress(target) },
    actions.togglePaused && {
      label: paused ? 'Resume' : 'Pause',
      icon: paused ? <Play {...ICON} /> : <Pause {...ICON} />,
      onSelect: () => actions.togglePaused?.(target),
    },
    actions.share && { label: 'Share', icon: <Share2 {...ICON} />, onSelect: () => actions.share?.(target) },
    actions.remove && {
      label: 'Delete',
      icon: <Trash2 {...ICON} />,
      destructive: true,
      separatorBefore: true,
      onSelect: () => actions.remove?.(target.id),
    },
  ]
  return items.filter((item): item is DropdownItem => !!item)
}

/**
 * A right-click on whatever it wraps opens the menu of `items`. The wrapped
 * row or name keeps its own click and focus; the same actions are under its
 * "…" for a finger or the keyboard.
 */
export function RightClickMenu({ label, items, children }: { label: string; items: DropdownItem[]; children: ReactNode }) {
  if (items.length === 0) return <>{children}</>
  return (
    <ContextMenu
      trigger="contextmenu"
      label={label}
      items={items.map(item => ({
        id: item.label,
        label: item.label,
        icon: item.icon,
        destructive: item.destructive,
        disabled: item.disabled,
        onSelect: item.onSelect,
      }))}
    >
      {children}
    </ContextMenu>
  )
}
