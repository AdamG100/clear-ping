'use client'

import { cn } from '@/lib/utils'
import { Block } from '../dashboard/skeleton'
import { PANEL, PANEL_INSET } from './panel'

/**
 * Placeholders shaped like the Overview: the same panels, the same rows, so
 * the page fills in where it stood and nothing jumps when the figures arrive.
 */

/** A panel's title with a note under it, as `PanelHeader` draws them. */
function HeaderSkeleton() {
  return (
    <div className={cn(PANEL_INSET, 'py-3 @3xl/main:py-4')}>
      <Block className="h-4 w-32" />
      <Block className="mt-1.5 h-4 w-72 max-w-full" />
    </div>
  )
}

function RowSkeleton() {
  return (
    <div className={cn(PANEL_INSET, 'flex min-h-14 items-center gap-3 border-t border-border py-2')}>
      <Block className="h-5 w-16 shrink-0 rounded-full" />
      <div className="min-w-0 flex-1">
        <Block className="h-3.5 w-40 max-w-full" />
        <Block className="mt-1.5 h-3 w-56 max-w-full" />
      </div>
      <Block className="h-3 w-16 shrink-0" />
    </div>
  )
}

/**
 * The day on the overview, before /api/overview has answered: the strip of
 * the last 24 hours with its times and key, then who had trouble. It comes
 * later than the rest of the page, which has the readings already.
 */
export function OverviewDaySkeleton() {
  return (
    <div role="status" aria-busy="true">
      <span className="sr-only">Reading the last 24 hours</span>
      <section className={PANEL} aria-hidden="true">
        <HeaderSkeleton />
        <div className={cn(PANEL_INSET, 'pb-4')}>
          <Block className="h-8 w-full rounded-sm @xl/main:h-10" />
          <div className="mt-1.5 flex h-4 justify-around">
            {[0, 1, 2, 3].map(tick => (
              <Block key={tick} className="h-3 w-10" />
            ))}
          </div>
          <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1">
            {[24, 32, 36, 24].map((width, index) => (
              <Block key={index} className="h-3" style={{ width: `${width * 0.25}rem` }} />
            ))}
          </div>
        </div>
        <div className={cn(PANEL_INSET, 'border-t border-border bg-muted/40 py-2.5')}>
          <Block className="h-5 w-40" />
        </div>
        {[0, 1].map(row => (
          <RowSkeleton key={row} />
        ))}
      </section>
    </div>
  )
}

/**
 * The overview before the targets have arrived: the status panel with its
 * four figures, the groups and the day. Shown instead of the page with
 * nothing in it yet, whose figures read 0 of 0 and whose headline said it was
 * waiting for the first readings, before every number changed at once.
 */
export function OverviewSkeleton() {
  return (
    <div className="space-y-4 @2xl/main:space-y-6" role="status" aria-busy="true">
      <span className="sr-only">Loading the overview</span>
      <div aria-hidden="true" className="space-y-4 @2xl/main:space-y-6">
        <section className={PANEL}>
          <div className={cn(PANEL_INSET, 'flex items-center gap-3 py-3 @3xl/main:py-4')}>
            <Block className="size-9 shrink-0 rounded-xl" />
            <div className="min-w-0 flex-1">
              <Block className="h-4 w-48 max-w-full" />
              <Block className="mt-1.5 h-4 w-80 max-w-full" />
            </div>
          </div>
          {/* As the figures fold: two by two on a phone, four abreast when wide. */}
          <div className="grid grid-cols-2 border-t border-border @4xl/main:grid-cols-4">
            {[0, 1, 2, 3].map(figure => (
              <div
                key={figure}
                className={cn(
                  'px-3 py-3 @3xl/main:px-4',
                  figure % 2 === 1 && 'border-l border-border',
                  figure >= 2 && 'border-t border-border @4xl/main:border-t-0',
                  figure > 0 && '@4xl/main:border-l'
                )}
              >
                <Block className="h-3 w-24 max-w-full" />
                <Block className="mt-1.5 h-7 w-12" />
                <Block className="mt-1.5 h-3 w-32 max-w-full" />
              </div>
            ))}
          </div>
        </section>

        <section className={PANEL}>
          <HeaderSkeleton />
          {[0, 1, 2, 3].map(row => (
            <RowSkeleton key={row} />
          ))}
        </section>
      </div>
      <OverviewDaySkeleton />
    </div>
  )
}
