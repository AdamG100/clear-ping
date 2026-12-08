'use client'

import { Share2 } from 'lucide-react'
import { Button } from '@/components/arc/button/button'
import { SearchField } from '@/components/arc/search-field/search-field'
import SegmentedControl from '@/components/arc/segmented-control/segmented-control'
import type { MonitorFilter } from '@/lib/targets/monitor-state'

interface ToolbarProps {
  search: string
  onSearchChange: (value: string) => void
  filter: MonitorFilter
  onFilterChange: (filter: MonitorFilter) => void
  counts: Record<MonitorFilter, number>
  /** Share every monitor, or import ones another ClearPing sent. */
  onShareOrImport: () => void
}

/** The search box, which the `/` shortcut focuses. */
export const MONITORS_SEARCH_ID = 'monitors-search'

const FILTERS: { value: MonitorFilter; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'failing', label: 'Failing' },
  { value: 'up', label: 'Up' },
  { value: 'paused', label: 'Paused' },
]

/**
 * Above the table: finding monitors and narrowing them by how they stand.
 * What is done to the ones ticked is the bar that floats up when any are
 * (selection-bar.tsx).
 */
export function Toolbar({ search, onSearchChange, filter, onFilterChange, counts, onShareOrImport }: ToolbarProps) {
  return (
    <div className="flex flex-col gap-3 p-3 @3xl/main:flex-row @3xl/main:items-center @3xl/main:p-4">
      {/* Its placeholder says what it is, so its label is said, not shown. */}
      <div className="min-w-0 flex-1 [&_label]:sr-only @3xl/main:max-w-sm">
        <SearchField id={MONITORS_SEARCH_ID} label="Search monitors" placeholder="Search monitors…" value={search} onValueChange={onSearchChange} />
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
        <Button type="button" variant="secondary" size="sm" onClick={onShareOrImport}>
          <Share2 size={16} strokeWidth={1.75} aria-hidden="true" />
          Share or import
        </Button>
      </div>
    </div>
  )
}
