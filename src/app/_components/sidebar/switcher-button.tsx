'use client'

import { Search } from 'lucide-react'
import { Kbd, useSwitcherShortcut } from '../navigation/modifier-key'

/**
 * The search box at the top of the sidebar's pages. It is a button, not a
 * field: pressing it opens the quick switcher, where the typing is done.
 */
export function SwitcherButton({ onOpen }: { onOpen: () => void }) {
  const shortcut = useSwitcherShortcut()
  return (
    <button
      type="button"
      onClick={onOpen}
      aria-keyshortcuts="Control+K Meta+K"
      className="flex h-9 w-full cursor-pointer items-center gap-2 rounded-lg border border-border bg-background px-3 text-sm text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
    >
      <Search size={16} strokeWidth={1.75} aria-hidden="true" />
      <span className="flex-1 text-left">Search and jump to</span>
      <span className="flex items-center gap-1" aria-hidden="true">
        {shortcut.split(' ').map(key => <Kbd key={key}>{key}</Kbd>)}
      </span>
    </button>
  )
}
