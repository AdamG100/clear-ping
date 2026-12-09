import type { TreeGrip } from '@/components/reorderable-tree'
import { cn } from '@/lib/utils'

/**
 * The six dots on the left of a row that move it: pressed and dragged, or
 * given the arrow keys. Faint until the row is pointed at, or always on a
 * touch screen, where there is no pointing.
 */
export function RowGrip({ grip, hoverGroup }: { grip: TreeGrip; hoverGroup: 'monitor' | 'group' }) {
  return (
    <button
      {...grip}
      className={cn(
        '-mr-1 shrink-0 cursor-grab touch-none p-0.5 transition-colors active:cursor-grabbing touch:px-1 touch:py-2',
        'text-muted-foreground/0 hover:text-muted-foreground/70! focus-visible:text-muted-foreground/70 touch:text-muted-foreground/40',
        hoverGroup === 'monitor' ? 'group-hover/monitor:text-muted-foreground/40' : 'group-hover/group:text-muted-foreground/40'
      )}
    >
      {/* The six dots as one path: a row has little room to spare for elements. */}
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={4} strokeLinecap="round" aria-hidden="true" className="h-3.5 w-3.5">
        <path d="M9 12h.01M9 5h.01M9 19h.01M15 12h.01M15 5h.01M15 19h.01" />
      </svg>
    </button>
  )
}
