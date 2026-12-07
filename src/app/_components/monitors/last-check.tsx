'use client'

import { memo, useSyncExternalStore } from 'react'
import { relativeTime } from '@/lib/targets/monitor-state'

/** How often "3m ago" moves on. */
const TICK_MS = 15_000

let now = Date.now()
let timer: ReturnType<typeof setInterval> | undefined
const listeners = new Set<() => void>()

function subscribe(listener: () => void) {
  if (listeners.size === 0) {
    now = Date.now()
    timer = setInterval(() => {
      now = Date.now()
      for (const each of listeners) each()
    }, TICK_MS)
  }
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
    if (listeners.size === 0 && timer) clearInterval(timer)
  }
}

/**
 * How long ago a monitor was last read, as "3m ago".
 *
 * Each one listens to a shared clock itself, so that when it ticks only these
 * few words are drawn again, not every row of the table they sit in.
 */
export const LastCheck = memo(function LastCheck({ at }: { at: Date | number | undefined }) {
  const current = useSyncExternalStore(subscribe, () => now, () => now)
  return <>{relativeTime(at, current)}</>
})
