import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'

/**
 * The panel every part of the Overview sits in, drawn as the Monitors page
 * draws its table: one rounded surface, a header across the top and rows
 * under it that run to its edges.
 */
export const PANEL = 'overflow-hidden rounded-3xl border border-border bg-card text-foreground'

/** The padding of a panel's header and of its rows, so the two line up. */
export const PANEL_INSET = 'px-3 @3xl/main:px-4'

/** A row of a panel's list: the same height, hover and divider as a monitor's row. */
export const PANEL_ROW = cn(PANEL_INSET, 'min-h-14 border-t border-border py-2 transition-colors hover:bg-sidebar-row-hover focus-visible:bg-sidebar-row-hover')

/** The small column titles over a list, as the Monitors table has them. */
export const COLUMN_TITLE = 'text-xs text-muted-foreground'

export function PanelHeader({ id, title, note, action }: { id: string; title: string; note?: ReactNode; action?: ReactNode }) {
  return (
    <div className={cn(PANEL_INSET, 'flex flex-wrap items-center justify-between gap-x-4 gap-y-2 py-3 @3xl/main:py-4')}>
      <div className="min-w-0">
        <h2 id={id} className="text-sm font-medium">{title}</h2>
        {note && <p className="mt-0.5 text-sm text-muted-foreground">{note}</p>}
      </div>
      {action}
    </div>
  )
}

/**
 * A row that opens something: a status pill, what it is, and a note at the
 * right. On a phone the pill sits over the text and the note beside both;
 * with room the three go along the row, the pill in a column of its own.
 */
export const PILL_ROW = cn(
  PANEL_ROW,
  'grid w-full cursor-pointer grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 text-left @2xl/main:grid-cols-[5.5rem_minmax(0,1fr)_auto]'
)
export const PILL_CELL = 'col-start-1 row-start-1 flex justify-self-start'
export const TEXT_CELL = 'col-start-1 row-start-2 min-w-0 @2xl/main:col-start-2 @2xl/main:row-start-1'
export const NOTE_CELL = 'col-start-2 row-span-2 row-start-1 shrink-0 text-right @2xl/main:col-start-3 @2xl/main:row-span-1'
