'use client'

import type { ReactNode } from 'react'
import { Badge, type BadgeTone } from '@/components/arc/badge/badge'
import { Tooltip } from '@/components/arc/tooltip/tooltip'
import { cn } from '@/lib/utils'

/**
 * A page in the sidebar's navigation: a row with its icon, in the full
 * sidebar, and the same page as an icon on the rail (sidebar-rail.tsx).
 */
export interface NavItem {
  key: string
  icon: ReactNode
  label: string
  /** Whether it is the page on show. */
  current: boolean
  /** Without it, while off, it cannot be opened. */
  onOpen?: () => void
  /** Why it is greyed out, when the tool is turned off. */
  off?: string
  /** Something there wants a look: shown as a count. */
  count?: number
  countTone?: BadgeTone
  countLabel?: string
}

const ROW =
  'flex w-full min-w-0 items-center gap-3 rounded-xl px-3 py-2 text-left text-sm font-medium transition-colors'

/** The look of a row, for the links in the Help section that are not pages. */
export function navRowClass(current = false, off = false): string {
  return cn(
    ROW,
    off
      ? 'text-muted-foreground opacity-60 hover:opacity-80'
      : current
        ? 'bg-primary/15 text-sidebar-foreground'
        : 'text-sidebar-foreground/85 hover:bg-sidebar-row-hover hover:text-sidebar-foreground',
    'cursor-pointer disabled:cursor-not-allowed'
  )
}

export function NavRow({ item }: { item: NavItem }) {
  const off = Boolean(item.off)
  const row = (
    <button
      type="button"
      onClick={item.onOpen}
      disabled={!item.onOpen}
      aria-current={item.current ? 'page' : undefined}
      aria-label={
        off
          ? `${item.label}: ${item.off}`
          : item.count !== undefined && item.countLabel
            ? `${item.label}, ${item.countLabel}`
            : undefined
      }
      className={navRowClass(item.current, off)}
      suppressHydrationWarning
    >
      <span className={cn('flex shrink-0', item.current && !off && 'text-primary')}>{item.icon}</span>
      <span className="min-w-0 flex-1 truncate">{item.label}</span>
      {off ? (
        <span className="shrink-0 text-xs font-normal">Off</span>
      ) : (
        item.count !== undefined && item.count > 0 && (
          <Badge size="sm" tone={item.countTone ?? 'danger'}>{item.count}</Badge>
        )
      )}
    </button>
  )
  // A disabled button gives a tooltip nothing to hang on: the span does.
  return off ? (
    <Tooltip content={item.off} side="right">
      <span className="flex min-w-0">{row}</span>
    </Tooltip>
  ) : (
    row
  )
}
