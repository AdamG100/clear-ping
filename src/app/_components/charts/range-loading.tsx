'use client'

import { AnimatePresence, motion, useReducedMotion } from 'motion/react'
import { TextShimmer } from '@/components/arc/text-shimmer/text-shimmer'
import { TIME_RANGE_CONFIG, type TimeRange } from '@/types/probe'

/** What is being loaded, in words: "Loading 30 days of readings". */
export function rangeLoadingLabel(timeRange: TimeRange, zoomed: boolean): string {
  if (zoomed) return 'Loading the zoomed period'
  const label = TIME_RANGE_CONFIG[timeRange].label.toLowerCase().replace(/^1 hour/, 'an hour').replace(/^1 /, 'a ')
  return `Loading ${label} of readings`
}

/**
 * Said over charts while a new time range loads, where the eye already is.
 *
 * What is on screen stays, dimmed, until the new readings arrive; this pill
 * floats over it and stays in view as the page scrolls. It takes no room, so
 * nothing moves when it comes and goes.
 */
export function RangeLoading({ active, label }: { active: boolean; label: string }) {
  const reduce = useReducedMotion()
  return (
    <div className="pointer-events-none sticky top-3 z-20 h-0" role="status" aria-live="polite">
      <AnimatePresence>
        {active && (
          <motion.div
            key="loading"
            className="flex justify-center"
            initial={reduce ? { opacity: 0 } : { opacity: 0, y: -6 }}
            animate={{ opacity: 1, y: 0, transition: { duration: 0.18 } }}
            exit={{ opacity: 0, transition: { duration: 0.12 } }}
          >
            <span className="rounded-full border border-border bg-card px-3 py-1.5 text-xs text-foreground shadow-sm">
              <TextShimmer>{label}</TextShimmer>
            </span>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}
