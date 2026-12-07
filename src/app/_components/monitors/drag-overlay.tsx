'use client'

import type { ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { motion, type MotionValue } from 'motion/react'
import { DRAG_SPRING, type ActiveTargetDrag } from './use-target-drag'

const SHADOW_RESTING = '0 0 0 0 rgb(0 0 0 / 0)'
const SHADOW_LIFTED = '0 14px 32px -10px rgb(0 0 0 / 0.55)'

/**
 * The copy of a row that follows the pointer. Rendered into the body so no
 * table's `overflow: hidden` can clip it on the way to another group.
 */
export function RowDragOverlay({ drag, x, y, children }: { drag: ActiveTargetDrag; x: MotionValue<number>; y: MotionValue<number>; children: ReactNode }) {
  const lifted = drag.phase === 'dragging'
  const absorbing = drag.phase === 'absorbing'
  return createPortal(
    <motion.div aria-hidden="true" className="pointer-events-none fixed left-0 top-0 z-50" style={{ x, y, width: drag.width }}>
      <motion.div
        className="rounded-xl border border-primary/40 bg-card"
        initial={{ scale: 1, opacity: 1, boxShadow: SHADOW_RESTING }}
        animate={{
          scale: lifted ? 1.01 : absorbing ? 0.92 : 1,
          opacity: absorbing ? 0 : 1,
          boxShadow: lifted ? SHADOW_LIFTED : SHADOW_RESTING,
        }}
        transition={DRAG_SPRING}
      >
        {children}
      </motion.div>
    </motion.div>,
    document.body
  )
}
