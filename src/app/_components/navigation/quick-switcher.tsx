'use client'

import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { Dialog, DialogContent } from '@/components/arc/dialog/dialog'
import { SearchField } from '@/components/arc/search-field/search-field'
import { SearchResults } from '@/components/search-results'
import { arrangeSwitcher, flatten, stepThrough, type SwitcherItem } from '@/lib/navigation/switcher'
import { cn } from '@/lib/utils'
import { useMask } from '../privacy/use-privacy'
import { KIND_ICON } from '../monitors/kind-icon'
import { Kbd } from './modifier-key'
import { readRecent } from './recent-places'

const STATE_DOT: Record<NonNullable<SwitcherItem['state']>, string> = {
  up: 'bg-success',
  down: 'bg-destructive',
  degraded: 'bg-warning',
  paused: 'bg-muted-foreground/50',
  hold: 'bg-warning',
  pending: 'bg-muted-foreground/50',
}

const STATE_WORD: Record<NonNullable<SwitcherItem['state']>, string> = {
  up: 'Up',
  down: 'Down',
  degraded: 'Degraded',
  paused: 'Paused',
  hold: 'On hold',
  pending: 'Pending',
}

interface QuickSwitcherProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** Everything there is to go to or do: the pages, the monitors, the groups and the actions. */
  items: SwitcherItem[]
  /** Run what was chosen. The switcher has closed by then. */
  onChoose: (item: SwitcherItem) => void
}

/**
 * Jump to anything by typing a few letters of it: a page, a monitor, a
 * group, or something to do. Opened with Ctrl K (Cmd K), the search button
 * above the sidebar's pages, or the one in the top bar on a phone.
 */
export function QuickSwitcher({ open, onOpenChange, items, onChoose }: QuickSwitcherProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        title="Quick switcher"
        description="Jump to a page, monitor or group, or run an action."
        style={{ width: 'min(calc(100vw - 2rem), 36rem)' }}
        // The field is what is wanted: not the close button that comes first.
        onOpenAutoFocus={event => {
          event.preventDefault()
          document.getElementById(FIELD_ID)?.focus()
        }}
      >
        <Switcher items={items} onChoose={item => { onOpenChange(false); onChoose(item) }} />
      </DialogContent>
    </Dialog>
  )
}

const FIELD_ID = 'quick-switcher-field'

/** Mounted while the dialog is open, so each opening starts with an empty field and the places opened most recently. */
function Switcher({ items, onChoose }: { items: SwitcherItem[]; onChoose: (item: SwitcherItem) => void }) {
  const mask = useMask()
  const listId = useId()
  const [query, setQuery] = useState('')
  const [recent] = useState(readRecent)
  // Opening starts on the first one that can be opened.
  const [active, setActive] = useState(() => flatten(arrangeSwitcher(items, '', recent)).findIndex(item => !item.disabled))
  const listRef = useRef<HTMLDivElement>(null)

  const sections = useMemo(() => arrangeSwitcher(items, query, recent), [items, query, recent])
  const flat = useMemo(() => flatten(sections), [sections])
  const optionId = (index: number) => `${listId}-${index}`

  // Typing starts again from the best match; the keys move from there.
  const typed = (value: string) => {
    setQuery(value)
    const first = flatten(arrangeSwitcher(items, value, recent))
    setActive(first.findIndex(item => !item.disabled))
  }
  const current = active >= 0 && active < flat.length ? active : -1
  useEffect(() => {
    if (current >= 0) document.getElementById(optionId(current))?.scrollIntoView({ block: 'nearest' })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [current])

  const onKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      const next = stepThrough(flat, current, event.key === 'ArrowDown' ? 1 : -1)
      if (next !== -1) setActive(next)
    } else if (event.key === 'Home' || event.key === 'End') {
      if (!event.ctrlKey) return
      event.preventDefault()
      setActive(event.key === 'Home' ? stepThrough(flat, -1, 1) : stepThrough(flat, flat.length, -1))
    } else if (event.key === 'Enter') {
      event.preventDefault()
      const chosen = flat[current]
      if (chosen && !chosen.disabled) onChoose(chosen)
    }
  }

  let index = -1
  return (
    <div className="flex flex-col gap-3">
      <div className="[&_label]:sr-only">
        <SearchField
          id={FIELD_ID}
          label="Search pages, monitors and groups"
          placeholder="Search pages, monitors and groups…"
          value={query}
          onValueChange={typed}
          onKeyDown={onKeyDown}
          role="combobox"
          aria-expanded="true"
          aria-controls={listId}
          aria-activedescendant={current >= 0 ? optionId(current) : undefined}
          aria-autocomplete="list"
          autoComplete="off"
        />
      </div>

      <SearchResults query={query}>
        <div ref={listRef} id={listId} role="listbox" aria-label="Results" className="-mx-2 max-h-[min(24rem,50dvh)] overflow-y-auto px-2">
          {sections.length === 0 && <p className="px-2 py-6 text-center text-sm text-muted-foreground" role="status">Nothing matches &ldquo;{query.trim()}&rdquo;.</p>}
          {sections.map(section => (
            <div key={section.heading} role="group" aria-label={section.heading} className="pb-2">
              <div className="px-2 pb-1 pt-2 text-xs font-medium text-muted-foreground" aria-hidden="true">{section.heading}</div>
              {section.items.map(item => {
                index++
                const at = index
                const selected = at === current
                return (
                  <div
                    key={item.key}
                    id={optionId(at)}
                    role="option"
                    aria-selected={selected}
                    aria-disabled={item.disabled || undefined}
                    onMouseMove={() => !item.disabled && !selected && setActive(at)}
                    onClick={() => !item.disabled && onChoose(item)}
                    className={cn(
                      'flex cursor-pointer items-center gap-3 rounded-lg px-2 py-2 text-sm',
                      selected && 'bg-muted',
                      item.disabled && 'cursor-not-allowed opacity-50'
                    )}
                  >
                    {item.state && (
                      <span className={cn('size-2 shrink-0 rounded-full', STATE_DOT[item.state])} role="img" aria-label={STATE_WORD[item.state]} />
                    )}
                    {item.monitorKind && (() => {
                      const Icon = KIND_ICON[item.monitorKind]
                      return <Icon size={14} strokeWidth={1.75} aria-hidden className="shrink-0 text-muted-foreground" />
                    })()}
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-foreground">{item.kind === 'monitor' ? mask.text(item.label) : item.label}</span>
                      {(item.detail || item.off) && (
                        <span className="block truncate text-xs text-muted-foreground">
                          {item.off ?? (item.kind === 'monitor' && item.detail ? mask.address(item.detail) : item.detail)}
                        </span>
                      )}
                    </span>
                    {selected && !item.disabled && <Kbd>Enter</Kbd>}
                  </div>
                )
              })}
            </div>
          ))}
        </div>
      </SearchResults>

      <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground" aria-hidden="true">
        <span className="flex items-center gap-1"><Kbd>↑</Kbd><Kbd>↓</Kbd> to move</span>
        <span className="flex items-center gap-1"><Kbd>Enter</Kbd> to open</span>
        <span className="flex items-center gap-1"><Kbd>Esc</Kbd> to close</span>
      </p>
    </div>
  )
}
