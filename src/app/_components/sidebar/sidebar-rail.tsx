'use client'

import { PanelLeftOpen, Search } from 'lucide-react'
import { Badge } from '@/components/arc/badge/badge'
import { Button } from '@/components/arc/button/button'
import { Tooltip } from '@/components/arc/tooltip/tooltip'
import type { NavItem } from './nav-row'
import { SIDEBAR_EXPAND_BUTTON_ID } from './use-sidebar-drawer'

/**
 * The sidebar collapsed: a strip of icons down the edge of the page, one for
 * each page, with the count that wants a look pinned to its corner so that a
 * failing monitor or a firing alert is seen from every page.
 */

const ICON = { size: 16, strokeWidth: 1.75, 'aria-hidden': true } as const

/**
 * A button and its name, shown to its right. Above or below, where a name
 * usually goes, it would lie over the next button in the rail.
 */
function Beside({ name, children }: { name: string; children: React.ReactElement }) {
  return <Tooltip content={name} side="right">{children}</Tooltip>
}

function RailButton({ item }: { item: NavItem }) {
  const off = Boolean(item.off)
  const counted = !off && item.count !== undefined && item.count > 0
  const name = off ? `${item.label}: ${item.off}` : counted && item.countLabel ? `${item.label}: ${item.countLabel}` : item.label
  const button = (
    <span className="relative">
      <Button
        type="button"
        variant={item.current && !off ? 'primary' : 'ghost'}
        size="sm"
        onClick={item.onOpen}
        disabled={!item.onOpen}
        aria-current={item.current ? 'page' : undefined}
        aria-label={name}
      >
        {item.icon}
      </Button>
      {counted && (
        <span className="pointer-events-none absolute -right-1.5 -top-1.5" aria-hidden="true">
          <Badge tone={item.countTone ?? 'danger'} size="sm">{item.count}</Badge>
        </span>
      )}
    </span>
  )
  return (
    <Beside name={name}>
      {/* Greyed out when off, but still a way to where it is turned on. */}
      {off ? <span className="opacity-45">{button}</span> : button}
    </Beside>
  )
}

export function SidebarRail({ items, help, onExpand, onOpenSwitcher }: { items: NavItem[]; help: NavItem[]; onExpand?: () => void; onOpenSwitcher: () => void }) {
  return (
    <>
      <div className="flex h-[4.25rem] shrink-0 items-center justify-center border-b border-sidebar-border">
        <Beside name="Expand sidebar">
          <Button id={SIDEBAR_EXPAND_BUTTON_ID} type="button" variant="ghost" size="sm" onClick={onExpand} aria-label="Expand sidebar">
            <PanelLeftOpen {...ICON} />
          </Button>
        </Beside>
      </div>

      <div className="flex shrink-0 justify-center pt-2">
        <Beside name="Search and jump to">
          <Button type="button" variant="ghost" size="sm" onClick={onOpenSwitcher} aria-label="Search and jump to" aria-keyshortcuts="Control+K Meta+K">
            <Search {...ICON} />
          </Button>
        </Beside>
      </div>

      <nav className="flex min-h-0 flex-1 flex-col items-center gap-1.5 overflow-y-auto py-2 [scrollbar-width:none]" aria-label="Pages">
        {items.map(item => <RailButton key={item.key} item={item} />)}
      </nav>

      <div className="flex shrink-0 flex-col items-center gap-1.5 border-t border-sidebar-border py-3 pb-[calc(0.75rem+var(--safe-bottom))]">
        {help.map(item => <RailButton key={item.key} item={item} />)}
      </div>
    </>
  )
}
