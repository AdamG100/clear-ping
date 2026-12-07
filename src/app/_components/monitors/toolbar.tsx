'use client'

import { FolderInput, Pause, Play, Share2, Trash2, X } from 'lucide-react'
import { DropdownMenu, type DropdownItem } from '@/components/arc/dropdown-menu/dropdown-menu'
import { SearchField } from '@/components/arc/search-field/search-field'
import SegmentedControl from '@/components/arc/segmented-control/segmented-control'
import type { MonitorFilter } from '@/lib/targets/monitor-state'

const ICON = { size: 16, strokeWidth: 1.75, 'aria-hidden': true } as const

/** What the Actions menu does to the ticked monitors. Each is left out where the account may not. */
export interface BulkActions {
  moveToGroup?: () => void
  pause?: () => void
  resume?: () => void
  share: () => void
  remove?: () => void
}

interface ToolbarProps {
  search: string
  onSearchChange: (value: string) => void
  filter: MonitorFilter
  onFilterChange: (filter: MonitorFilter) => void
  counts: Record<MonitorFilter, number>
  /** How many are ticked. */
  selected: number
  onClearSelection: () => void
  actions: BulkActions
}

const FILTERS: { value: MonitorFilter; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'failing', label: 'Failing' },
  { value: 'up', label: 'Up' },
  { value: 'paused', label: 'Paused' },
]

/** Above the table: finding monitors, narrowing them by how they stand, and acting on the ones ticked. */
export function Toolbar({ search, onSearchChange, filter, onFilterChange, counts, selected, onClearSelection, actions }: ToolbarProps) {
  const none = selected === 0
  const items: (DropdownItem | false | undefined)[] = [
    actions.moveToGroup && { label: 'Move to group', icon: <FolderInput {...ICON} />, disabled: none, onSelect: actions.moveToGroup },
    actions.pause && { label: 'Pause', icon: <Pause {...ICON} />, disabled: none, onSelect: actions.pause },
    actions.resume && { label: 'Resume', icon: <Play {...ICON} />, disabled: none, onSelect: actions.resume },
    { label: none ? 'Share or import' : 'Share', icon: <Share2 {...ICON} />, onSelect: actions.share },
    actions.remove && { label: 'Delete', icon: <Trash2 {...ICON} />, destructive: true, separatorBefore: true, onSelect: actions.remove },
    !none && { label: 'Clear selection', icon: <X {...ICON} />, separatorBefore: true, onSelect: onClearSelection },
  ]
  const menu = items.filter((item): item is DropdownItem => !!item)

  return (
    <div className="flex flex-col gap-3 p-3 @3xl/main:flex-row @3xl/main:items-center @3xl/main:p-4">
      {/* Its placeholder says what it is, so its label is said, not shown. */}
      <div className="min-w-0 flex-1 [&_label]:sr-only @3xl/main:max-w-sm">
        <SearchField label="Search monitors" placeholder="Search monitors…" value={search} onValueChange={onSearchChange} />
      </div>
      <div className="flex flex-wrap items-center gap-3 @3xl/main:ml-auto">
        <SegmentedControl
          label="Show"
          value={filter}
          onValueChange={value => onFilterChange(value as MonitorFilter)}
          options={FILTERS.map(option => ({
            ...option,
            accessory: <span className="font-mono text-[11px] tabular-nums text-muted-foreground">{counts[option.value]}</span>,
          }))}
        />
        <DropdownMenu label={none ? 'Actions' : `Actions (${selected})`} items={menu} />
      </div>
    </div>
  )
}
