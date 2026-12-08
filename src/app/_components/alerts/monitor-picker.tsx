'use client'

import { useId, useMemo, useState } from 'react'
import { ChevronDown } from 'lucide-react'
import { Button } from '@/components/arc/button/button'
import { Checkbox } from '@/components/arc/checkbox/checkbox'
import { SearchField } from '@/components/arc/search-field/search-field'
import { SearchResults } from '@/components/search-results'
import { groupDepth, groupName, isWithinGroup } from '@/lib/targets/group-path'
import { buildSidebarLayout, groupsInOrder, targetsWithin } from '@/lib/targets/sidebar-layout'
import { cn } from '@/lib/utils'
import type { GroupOrder, Target } from '@/types/probe'
import { Masked } from '../privacy/masked'

/** How many monitors are listed before "Show all": enough to see the shape of the list, not to bury what follows it. */
const SHOWN = 12

/**
 * The monitors an alert watches, laid out as the Monitors page lays them out:
 * a search, groups that fold, a tick for each monitor and each group, and how
 * many are ticked. It grows with the list, with no scroll box of its own;
 * past a dozen it is cut short until "Show all". What is ticked stays ticked
 * while a search hides it, and a group's tick still acts on the whole group.
 */
export function MonitorPicker({
  targets,
  groupOrders,
  selected,
  onChange,
}: {
  targets: Target[]
  groupOrders: GroupOrder[]
  selected: Set<string>
  onChange: (selected: Set<string>) => void
}) {
  const id = useId()
  const [search, setSearch] = useState('')
  const [folded, setFolded] = useState<Set<string>>(() => new Set())
  const [showAll, setShowAll] = useState(false)
  const layout = useMemo(() => buildSidebarLayout(targets, groupOrders), [targets, groupOrders])
  const byId = useMemo(() => new Map(targets.map(target => [target.id, target])), [targets])
  const query = search.trim().toLowerCase()

  // What a search leaves on show: the monitors it finds, everything in a group
  // whose name it finds, and the groups on the way down to them.
  const found = useMemo(() => {
    if (!query) return null
    const groups = groupsInOrder(layout)
    const named = groups.filter(group => groupName(group).toLowerCase().includes(query))
    const inNamed = (group: string) => named.some(match => isWithinGroup(group, match))
    const targetsFound = new Set(
      targets
        .filter(target => {
          const group = groups.find(each => layout.items[each]?.includes(target.id)) ?? ''
          return target.name.toLowerCase().includes(query) || target.host.toLowerCase().includes(query) || inNamed(group)
        })
        .map(target => target.id)
    )
    const groupsFound = new Set(groups.filter(group => inNamed(group) || targetsWithin(layout, group).some(member => targetsFound.has(member))))
    return { targets: targetsFound, groups: groupsFound }
  }, [query, layout, targets])

  const setMany = (ids: string[], tick: boolean) => {
    const next = new Set(selected)
    for (const each of ids) {
      if (tick) next.add(each)
      else next.delete(each)
    }
    onChange(next)
  }
  const toggleFold = (group: string) =>
    setFolded(current => {
      const next = new Set(current)
      if (next.has(group)) next.delete(group)
      else next.add(group)
      return next
    })

  // Walked once to decide what is drawn, so the cut falls in the same place the rows do.
  const { blocks, hidden } = useMemo(() => {
    const groups = groupsInOrder(layout).filter(group => !found || found.groups.has(group))
    let budget = query || showAll ? Infinity : SHOWN
    let left = 0
    const result: { group: string; rows: string[]; foldedAway: boolean; cut: boolean; folded: boolean }[] = []
    for (const group of groups) {
      const listed = (layout.items[group] ?? []).filter(member => !found || found.targets.has(member))
      const foldedAway = !query && [...folded].some(each => isWithinGroup(group, each) && each !== group)
      const open = !query && !folded.has(group) && !foldedAway
      const rows = open || query ? listed : []
      const visible = rows.slice(0, Math.max(0, budget))
      left += rows.length - visible.length
      budget -= visible.length
      result.push({ group, rows: visible, foldedAway, cut: rows.length > 0 && visible.length === 0, folded: !query && folded.has(group) })
    }
    return { blocks: result, hidden: left }
  }, [layout, found, query, showAll, folded])

  const shownIds = found ? [...found.targets] : targets.map(target => target.id)

  return (
    <div className="space-y-3">
      <div className="flex flex-col gap-2 @3xl/main:flex-row @3xl/main:items-center">
        <div className="min-w-0 flex-1 [&_label]:sr-only @3xl/main:max-w-sm">
          <SearchField label="Search monitors" placeholder="Search name, address or group" value={search} onValueChange={setSearch} />
        </div>
        <div className="flex items-center gap-1 @3xl/main:ml-auto">
          <span className="mr-1 text-sm tabular-nums text-muted-foreground" aria-live="polite">
            {selected.size} of {targets.length} ticked
          </span>
          <Button type="button" size="sm" variant="ghost" onClick={() => setMany(shownIds, true)} disabled={shownIds.length === 0}>
            {found ? 'Tick shown' : 'Tick all'}
          </Button>
          <Button type="button" size="sm" variant="ghost" onClick={() => setMany(shownIds, false)} disabled={shownIds.length === 0}>
            {found ? 'Untick shown' : 'Tick none'}
          </Button>
        </div>
      </div>

      <div className="overflow-hidden rounded-2xl border border-border bg-background">
        <SearchResults query={query}>
          {blocks.length === 0 && <p className="px-3 py-6 text-center text-sm text-muted-foreground">Nothing matches &ldquo;{search.trim()}&rdquo;.</p>}
          {blocks.map(({ group, rows, foldedAway, cut, folded: isFolded }, index) => {
            if (foldedAway || cut) return null
            const members = targetsWithin(layout, group)
            const count = members.filter(member => selected.has(member)).length
            const depth = groupDepth(group)
            const groupId = `${id}-group-${group}`
            const open = !isFolded
            return (
              <div key={group} className={cn(index > 0 && 'border-t border-border')}>
                <div className="flex min-h-11 items-center gap-2 bg-muted/30 pr-3 hover:bg-sidebar-row-hover" style={{ paddingLeft: 12 + depth * 16 }}>
                  <Checkbox
                    id={groupId}
                    checked={members.length > 0 && count === members.length ? true : count > 0 ? 'indeterminate' : false}
                    onCheckedChange={next => setMany(members, next === true)}
                    aria-label={`Every monitor in ${groupName(group)}`}
                    disabled={members.length === 0}
                  />
                  <label htmlFor={groupId} className="min-w-0 flex-1 cursor-pointer truncate text-sm font-medium text-foreground">
                    {groupName(group)}
                  </label>
                  <span className="text-xs tabular-nums text-muted-foreground">{count}/{members.length}</span>
                  {!query && (
                    <button
                      type="button"
                      onClick={() => toggleFold(group)}
                      aria-expanded={open}
                      aria-label={`${open ? 'Fold' : 'Unfold'} ${groupName(group)}`}
                      className="grid size-7 shrink-0 cursor-pointer place-items-center rounded-lg text-muted-foreground hover:text-foreground"
                    >
                      <ChevronDown size={16} strokeWidth={1.75} aria-hidden="true" className={cn('transition-transform motion-reduce:transition-none', !open && '-rotate-90')} />
                    </button>
                  )}
                </div>
                {rows.map(member => {
                  const target = byId.get(member)
                  if (!target) return null
                  const targetId = `${id}-target-${member}`
                  return (
                    <div key={member} className="flex min-h-11 items-center gap-2 border-t border-border pr-3 hover:bg-sidebar-row-hover" style={{ paddingLeft: 28 + depth * 16 }}>
                      <Checkbox id={targetId} checked={selected.has(member)} onCheckedChange={next => setMany([member], next === true)} aria-label={target.name} />
                      <label htmlFor={targetId} className="flex min-w-0 flex-1 cursor-pointer items-center gap-3">
                        <span className="min-w-0 truncate text-sm text-foreground"><Masked text value={target.name} /></span>
                        {/* A monitor named by its address would say it twice. */}
                        {target.host !== target.name && (
                          <span className="ml-auto hidden min-w-0 max-w-[45%] truncate font-mono text-[11px] text-muted-foreground @2xl/main:block">
                            <Masked value={target.host} />
                          </span>
                        )}
                      </label>
                    </div>
                  )
                })}
              </div>
            )
          })}
        </SearchResults>
        {hidden > 0 && (
          <div className="border-t border-border p-2 text-center">
            <Button type="button" variant="ghost" size="sm" onClick={() => setShowAll(true)}>
              Show all ({hidden} more)
            </Button>
          </div>
        )}
      </div>
    </div>
  )
}
