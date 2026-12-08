'use client'

import { motion } from 'motion/react'
import { Select } from '@/components/arc/select/select'
import SegmentedControl from '@/components/arc/segmented-control/segmented-control'
import type { TimeRange } from '@/types/probe'
import { TIME_RANGE_CONFIG } from '@/types/probe'

interface TimeRangeSelectorProps {
  value: TimeRange
  onChange: (value: TimeRange) => void
  /** A range change is still loading; shown on the control that triggered it. */
  busy?: boolean
  /** The shortest range offered: a monitor with a reading a day has nothing in the last hour. */
  shortest?: TimeRange
}

const RANGES = Object.keys(TIME_RANGE_CONFIG) as TimeRange[]

/**
 * Which period the charts show.
 *
 * Every range is one press away and all of them are on screen at once: with
 * nine there is still room for that, and a menu would hide the choice behind
 * a press of its own. What makes nine fit is that each is written the short
 * way (`6h`, `30d`). Where the pane is too narrow for all nine, the control
 * scrolls sideways and keeps the chosen one in view.
 */
export function TimeRangeSelector({ value, onChange, busy = false, shortest }: TimeRangeSelectorProps) {
  const ranges = RANGES.slice(shortest ? RANGES.indexOf(shortest) : 0)
  return (
    <div className="relative flex min-w-0 max-w-full">
      {/* On a phone the nine do not fit and a scrolling row hides some of them, so it is a list there. */}
      <div className="w-full @md/main:hidden">
        <Select
          label="Time range"
          value={value}
          onValueChange={range => onChange(range as TimeRange)}
          options={ranges.map(range => ({ value: range, label: TIME_RANGE_CONFIG[range].label }))}
        />
      </div>
      <div className="hidden min-w-0 max-w-full @md/main:flex">
        <SegmentedControl
          label="Time range"
          value={value}
          onValueChange={range => onChange(range as TimeRange)}
          options={ranges.map(range => ({ value: range, label: range }))}
        />
      </div>

      {/* A hairline running along the bottom of the control for as long as the
          range is loading, so the thing that was clicked shows it is working.
          It keeps moving: one that grew once and stopped looked finished. */}
      {busy && (
        <span className="pointer-events-none absolute inset-x-3 bottom-0 h-0.5 overflow-hidden rounded-full" aria-hidden="true">
          <motion.span
            className="absolute inset-y-0 w-1/3 rounded-full bg-primary/70 motion-reduce:hidden"
            initial={{ left: '-33%' }}
            animate={{ left: '100%' }}
            transition={{ duration: 1.1, ease: 'easeInOut', repeat: Infinity }}
          />
          <span className="absolute inset-0 hidden rounded-full bg-primary/50 motion-reduce:block" />
        </span>
      )}
    </div>
  )
}
