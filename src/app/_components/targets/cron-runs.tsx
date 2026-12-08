import { Tooltip } from '@/components/arc/tooltip/tooltip'
import { formatDuration } from '@/lib/heartbeat/timing'
import { formatInZone } from '@/lib/time-zone'
import type { DataPoint } from '@/types/probe'

/**
 * A cron job's runs in the period, each as one mark: the call came in, or it
 * was missed or reported a failure. A run has no round trip to draw as a band
 * and no path to be unpredictable, so this takes the place of the latency chart.
 */
interface CronRunsProps {
  points: DataPoint[]
  /** "over the last week", "in the zoomed period". */
  period: string
}

export function CronRuns({ points, period }: CronRunsProps) {
  const runs = points.filter(point => point.sampleCount > 0)
  const bad = runs.filter(point => point.isOnline === false || (point.packetLoss ?? 0) > 0).length

  return (
    <section className="rounded-3xl border border-border bg-card px-4 py-4 @2xl/main:px-6">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-sm font-medium text-foreground">Runs</h2>
        <p className="text-xs text-muted-foreground">Oldest first. Hover a mark for its time and how long the run took</p>
      </div>
      {runs.length === 0 ? (
        <p className="mt-2 text-sm text-muted-foreground">No runs {period}. Pick a longer range, or wait for the job&apos;s next call.</p>
      ) : (
        <>
          <p className="mt-1 text-sm text-foreground">
            {runs.length} run{runs.length === 1 ? '' : 's'} {period}, {bad === 0 ? 'none missed' : `${bad} missed or failed`}
          </p>
          <ol className="mt-3 flex flex-wrap gap-1" aria-label="Runs, oldest first">
            {runs.map(point => {
              const ok = point.isOnline !== false && (point.packetLoss ?? 0) === 0
              const when = formatInZone(point.timestamp, 'en-US', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })
              const took = point.latency !== null && point.latency > 0 ? `, took ${formatDuration(Math.max(1, Math.round(point.latency / 1000)))}` : ''
              const said = `${when}: ${ok ? 'on time' : 'missed or failed'}${took}`
              return (
                <li key={point.timestamp.getTime()}>
                  <Tooltip content={said}>
                    <span role="img" className="block h-5 w-2 rounded-sm" style={{ backgroundColor: ok ? 'var(--success)' : 'var(--danger)' }} aria-label={said} />
                  </Tooltip>
                </li>
              )
            })}
          </ol>
        </>
      )}
    </section>
  )
}
