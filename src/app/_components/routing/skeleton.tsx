'use client'

import { cn } from '@/lib/utils'

/**
 * Placeholders shaped like Routing's pages, for while they load: the same
 * cards and panels in the same places, so the page fills in where it stands
 * rather than jumping from a few grey lines to its real shape.
 */

const PANEL = 'min-w-0 rounded-3xl border border-border bg-card p-4 @2xl/main:p-6'

function Block({ className = '', style }: { className?: string; style?: React.CSSProperties }) {
  return <div className={cn('animate-pulse rounded-md bg-muted motion-reduce:animate-none', className)} style={style} />
}

/** A panel's title and the note beside it. */
function PanelHead({ title = 'w-32', note = 'w-48' }: { title?: string; note?: string }) {
  return (
    <div className="mb-4 flex flex-wrap items-baseline justify-between gap-2">
      <Block className={`h-4 ${title}`} />
      <Block className={`h-3 max-w-full ${note}`} />
    </div>
  )
}

export function RoutingSkeleton() {
  return (
    <div className="space-y-6" role="status" aria-busy="true">
      <span className="sr-only">Loading BGP monitoring</span>
      <div className="grid grid-cols-2 gap-4 @5xl/main:grid-cols-4">
        {[0, 1, 2, 3].map(index => <Block key={index} className="h-44 rounded-3xl" />)}
      </div>
      <div className={PANEL}>
        <PanelHead />
        <div className="grid gap-3 @5xl/main:grid-cols-3">
          {[0, 1, 2].map(index => <Block key={index} className="h-16 rounded-2xl" />)}
        </div>
      </div>
      <div className={PANEL}>
        <PanelHead />
        <div className="space-y-4">
          {[0, 1, 2].map(index => <Block key={index} className="h-16 rounded-2xl" />)}
        </div>
      </div>
    </div>
  )
}

/** One vantage point's card in "From your networks": its name and network, then its timeline. */
function VantageSkeleton() {
  return (
    <div className="min-w-0 space-y-4 rounded-2xl border border-border p-4">
      <div className="flex items-start gap-3">
        <Block className="size-8 shrink-0 rounded-lg" />
        <div className="min-w-0 flex-1">
          <Block className="h-4 w-40" />
          <Block className="mt-1.5 h-3 w-56 max-w-full" />
        </div>
      </div>
      <div className="space-y-3">
        <Block className="h-3 w-24" />
        {[0, 1, 2].map(index => (
          <div key={index} className="flex gap-3">
            <Block className="size-6 shrink-0 rounded-full" />
            <div className="min-w-0 flex-1">
              <Block className="h-3.5 w-3/4" />
              <Block className="mt-1.5 h-3 w-1/2" />
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}

/** The initial probe view. */
export function PrefixSkeleton() {
  return (
    <div role="status" aria-busy="true" className="space-y-4 @2xl/main:space-y-6">
      <span className="sr-only">Loading the prefix</span>
      <div aria-hidden="true" className="space-y-4 @2xl/main:space-y-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0">
            <div className="flex items-center gap-3">
              <Block className="h-8 w-56 max-w-full" />
              <Block className="h-6 w-20 rounded-full" />
            </div>
            <Block className="mt-2 h-4 w-96 max-w-full" />
            <Block className="mt-2 h-3 w-72 max-w-full" />
          </div>
          <Block className="h-10 w-36 rounded-lg" />
        </div>

        <div className="grid grid-cols-2 gap-3 @2xl/main:gap-4 @5xl/main:grid-cols-4">
          {[0, 1, 2, 3].map(index => (
            <div key={index} className="rounded-3xl border border-border bg-card p-4 @2xl/main:p-5">
              <Block className="h-3 w-20" />
              <Block className="mt-3 h-8 w-16" />
              <Block className="mt-2 h-3 w-32 max-w-full" />
            </div>
          ))}
        </div>

        <div className={PANEL}>
          <PanelHead title="w-36" note="w-0" />
          <div className="mb-4 flex flex-wrap gap-2">
            {[0, 1, 2].map(index => (
              <Block key={index} className="h-7 w-32 rounded-full" />
            ))}
          </div>
          <div className="grid gap-4 @4xl/main:grid-cols-2">
            <VantageSkeleton />
            <VantageSkeleton />
          </div>
        </div>

      </div>
    </div>
  )
}
