'use client'

import { MoreHorizontal } from 'lucide-react'
import { Button } from '@/components/arc/button/button'
import { DropdownMenu, type DropdownItem } from '@/components/arc/dropdown-menu/dropdown-menu'

/**
 * The "…" at the end of a row: everything that can be done to it, behind one
 * button, the same with a mouse or a finger. Pressing it, or anything in the
 * menu it opens, is not a press on the row: the menu is drawn in a portal,
 * but React still bubbles its events up through the row it belongs to.
 */
export function RowMenu({ label, items }: { label: string; items: DropdownItem[] }) {
  if (items.length === 0) return null
  return (
    <div onClick={event => event.stopPropagation()} onKeyDown={event => event.stopPropagation()} className="flex justify-end">
      <DropdownMenu
        label={label}
        items={items}
        trigger={
          <Button type="button" variant="ghost" size="sm" aria-label={label}>
            <MoreHorizontal size={16} strokeWidth={1.75} aria-hidden="true" />
          </Button>
        }
      />
    </div>
  )
}
