'use client'

import type { ReactNode } from 'react'
import { AnimatePresence, motion, useReducedMotion } from 'motion/react'
import { FolderInput, Pause, Pencil, Play, Share2, Trash2, X } from 'lucide-react'
import { Button } from '@/components/arc/button/button'
import { motionTokens } from '@/components/arc/lib/motion-tokens'
import { Tooltip } from '@/components/arc/tooltip/tooltip'

const ICON = { size: 16, strokeWidth: 1.75, 'aria-hidden': true } as const

/** What the bar does to the ticked monitors. Each is left out where the account may not. */
export interface BulkActions {
  moveToGroup?: () => void
  pause?: () => void
  resume?: () => void
  share: () => void
  remove?: () => void
  /** Only offered for exactly one ticked monitor. */
  edit?: () => void
}

/** A button that is its icon alone where the page is narrow, and says so to a screen reader either way. */
function BarButton({ label, icon, onClick, danger = false }: { label: string; icon: ReactNode; onClick: () => void; danger?: boolean }) {
  return (
    <Tooltip content={label}>
      <Button type="button" size="sm" variant={danger ? 'danger' : 'secondary'} onClick={onClick} aria-label={label}>
        {icon}
        <span className="hidden @3xl/main:inline">{label}</span>
      </Button>
    </Tooltip>
  )
}

/**
 * What can be done to the ticked monitors, in a bar that floats at the foot of
 * the page for as long as any are ticked. It is sticky, not fixed, at the end
 * of the page's own content: so it is centred in the pane and never over the
 * sidebar, stays on screen however far down the table is scrolled, and where
 * the table ends there is room under its last row.
 */
export function SelectionBar({ count, actions, onClear }: { count: number; actions: BulkActions; onClear: () => void }) {
  const reduced = useReducedMotion()
  return (
    <AnimatePresence>
      {count > 0 && (
        <motion.div
          key="selection-bar"
          role="region"
          aria-label="Selected monitors"
          // The bar takes the room under the table while it is there, and none while it is not.
          className="pointer-events-none sticky bottom-4 z-20 flex justify-center"
          initial={reduced ? { opacity: 0 } : { opacity: 0, y: 24 }}
          animate={reduced ? { opacity: 1, transition: { duration: motionTokens.duration.instant } } : { opacity: 1, y: 0, transition: motionTokens.spring.smooth }}
          exit={
            reduced
              ? { opacity: 0, transition: { duration: motionTokens.duration.instant } }
              : { opacity: 0, y: 16, transition: { duration: motionTokens.duration.exit, ease: [...motionTokens.ease.exit] } }
          }
        >
          <div className="pointer-events-auto flex max-w-full flex-wrap items-center justify-center gap-2 rounded-2xl border border-border-strong bg-popover px-3 py-2 text-popover-foreground shadow-2xl">
            <span className="px-1 text-sm font-medium tabular-nums" aria-live="polite">{count} selected</span>
            {actions.edit && count === 1 && <BarButton label="Edit" icon={<Pencil {...ICON} />} onClick={actions.edit} />}
            {actions.moveToGroup && <BarButton label="Move to group" icon={<FolderInput {...ICON} />} onClick={actions.moveToGroup} />}
            {actions.pause && <BarButton label="Pause" icon={<Pause {...ICON} />} onClick={actions.pause} />}
            {actions.resume && <BarButton label="Resume" icon={<Play {...ICON} />} onClick={actions.resume} />}
            <BarButton label="Share" icon={<Share2 {...ICON} />} onClick={actions.share} />
            {actions.remove && <BarButton label="Delete" icon={<Trash2 {...ICON} />} onClick={actions.remove} danger />}
            <Tooltip content="Clear selection">
              <Button type="button" size="sm" variant="ghost" onClick={onClear} aria-label="Clear selection">
                <X {...ICON} />
              </Button>
            </Tooltip>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  )
}
