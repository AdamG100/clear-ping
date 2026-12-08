import { Alert } from '@/components/arc/alert/alert'
import { Badge } from '@/components/arc/badge/badge'
import { Tooltip } from '@/components/arc/tooltip/tooltip'
import { cn } from '@/lib/utils'
import { formatInZone, inDisplayZone } from '@/lib/time-zone'
import type { DataPoint, LatestMeasurement, TargetStatistics } from '@/types/probe'

/**
 * A domain expiry monitor's page: when the registration runs out, who it is
 * with, and whether the lookups that say so are getting answers.
 *
 * A lookup has no round trip worth timing and no packets to lose, so this takes
 * the place of the timing and loss cards and the latency chart other monitors have.
 */

const DAY_MS = 24 * 60 * 60 * 1000
/** Fewer days left than this and the countdown turns amber: time to check it renews. */
const SOON_DAYS = 30

interface DomainPanelProps {
  latest: Omit<LatestMeasurement, 'byFamily'> | undefined
  statistics: TargetStatistics | null
  points: DataPoint[]
  /** "over the last day", "in the zoomed period". */
  period: string
}

const dateOf = (at: number) => new Date(at).toLocaleDateString('en-US', inDisplayZone({ month: 'short', day: 'numeric', year: 'numeric' }))
const sentence = (text: string) => text.charAt(0).toUpperCase() + text.slice(1)

function Fact({ label, children, mono }: { label: string; children: React.ReactNode; mono?: boolean }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className={cn('mt-0.5 break-words text-sm font-medium text-foreground', mono && 'font-mono')}>{children}</dd>
    </div>
  )
}

/** From the day it was registered to the day it runs out, with today marked on the way. */
function Term({ registeredAt, expiresAt, now, tone }: { registeredAt: number; expiresAt: number; now: number; tone: string }) {
  const span = expiresAt - registeredAt
  if (span <= 0) return null
  const gone = Math.min(1, Math.max(0, (now - registeredAt) / span))
  return (
    <div className="mt-5">
      <div className="relative h-2 overflow-hidden rounded-full bg-muted" aria-hidden="true">
        <span className="absolute inset-y-0 left-0 rounded-full" style={{ width: `${gone * 100}%`, backgroundColor: tone }} />
      </div>
      <div className="mt-1.5 flex justify-between gap-4 font-mono text-[11px] text-muted-foreground">
        <span>Registered {dateOf(registeredAt)}</span>
        <span>Expires {dateOf(expiresAt)}</span>
      </div>
    </div>
  )
}

/** Each lookup in the period as one mark: answered or not. */
function Lookups({ points, statistics, period }: Pick<DomainPanelProps, 'points' | 'statistics' | 'period'>) {
  const looked = points.filter(point => point.sampleCount > 0)
  const failed = statistics?.failedProbes ?? looked.filter(point => point.isOnline === false).length
  const count = statistics?.sampleCount ?? looked.length

  return (
    <section className="rounded-3xl border border-border bg-card px-4 py-4 @2xl/main:px-6">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-sm font-medium text-foreground">Lookups</h2>
        <p className="text-xs text-muted-foreground">The registry is asked twice a day</p>
      </div>
      {count === 0 ? (
        <p className="mt-2 text-sm text-muted-foreground">
          No lookups {period}. Pick a longer range, or use Measure now to look it up straight away.
        </p>
      ) : (
        <>
          <p className="mt-1 text-sm text-foreground">
            {count} lookup{count === 1 ? '' : 's'} {period}, {failed === 0 ? 'all answered' : `${failed} not answered`}
          </p>
          <ol className="mt-3 flex flex-wrap gap-1" aria-label="Lookups, oldest first">
            {looked.map(point => {
              const answered = point.isOnline !== false && (point.packetLoss ?? 0) < 100
              const when = formatInZone(point.timestamp, 'en-US', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })
              return (
                <li key={point.timestamp.getTime()}>
                  <Tooltip content={`${when}: ${answered ? 'answered' : 'not answered'}`}>
                    <span
                      role="img"
                      className="block h-5 w-2 rounded-sm"
                      style={{ backgroundColor: answered ? 'var(--success)' : 'var(--danger)' }}
                      aria-label={`${when}, ${answered ? 'answered' : 'not answered'}`}
                    />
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

export function DomainPanel({ latest, statistics, points, period }: DomainPanelProps) {
  const domain = latest?.details?.domain
  const failure = latest && !latest.success ? latest.errorMessage : undefined
  const registered = domain && domain.lookup === undefined ? domain : undefined
  // Only read with a registration, which only comes with a reading.
  const asOf = latest?.timestamp.getTime() ?? 0
  // Counted from the lookup that read it, as a domain expiry alert is.
  const daysLeft = registered?.expiresAt !== undefined ? Math.floor((registered.expiresAt - asOf) / DAY_MS) : undefined
  const tone = daysLeft === undefined ? 'var(--muted-foreground)' : daysLeft < 0 ? 'var(--danger)' : daysLeft < SOON_DAYS ? 'var(--warning)' : 'var(--success)'

  return (
    <div className="space-y-4 @2xl/main:space-y-6">
      {failure && domain?.lookup !== 'unregistered' && <Alert tone="danger" title="Last lookup failed">{failure}</Alert>}
      {domain?.lookup === 'unregistered' && (
        <Alert tone="danger" title="Not registered">
          The registry has no registration for {domain.name || 'this domain'}. Anyone could register it now.
        </Alert>
      )}

      {registered && (
        <section className="rounded-3xl border border-border bg-card px-4 py-5 @2xl/main:px-6">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="text-sm font-medium text-foreground">Registration</h2>
            {latest && (
              <p className="text-xs text-muted-foreground">
                Last looked up {formatInZone(latest.timestamp, 'en-US', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}
              </p>
            )}
          </div>

          {daysLeft !== undefined && registered.expiresAt !== undefined ? (
            <>
              <p className="mt-3 flex flex-wrap items-baseline gap-x-3 gap-y-1">
                <span className="text-4xl font-medium tabular-nums" style={{ color: tone }}>
                  {daysLeft < 0 ? -daysLeft : daysLeft}
                </span>
                <span className="text-sm text-foreground">
                  {daysLeft < 0
                    ? `day${daysLeft === -1 ? '' : 's'} since it expired on ${dateOf(registered.expiresAt)}`
                    : `day${daysLeft === 1 ? '' : 's'} left, until ${dateOf(registered.expiresAt)}`}
                </span>
              </p>
              {registered.registeredAt !== undefined && (
                <Term registeredAt={registered.registeredAt} expiresAt={registered.expiresAt} now={asOf} tone={tone} />
              )}
            </>
          ) : (
            <p className="mt-3 text-sm text-foreground">It is registered. Its registry does not say when it expires.</p>
          )}

          <dl className="mt-5 grid gap-x-8 gap-y-4 border-t border-border pt-4 @xl/main:grid-cols-3">
            {registered.registrar && <Fact label="Registrar">{registered.registrar}</Fact>}
            {registered.name && <Fact label="Looked up as" mono>{registered.name}</Fact>}
            {registered.status.length > 0 && (
              <Fact label="Status">
                <span className="mt-1 flex flex-wrap gap-1.5">
                  {registered.status.map(status => <Badge key={status} size="sm" tone="neutral">{sentence(status)}</Badge>)}
                </span>
              </Fact>
            )}
          </dl>
        </section>
      )}

      <Lookups points={points} statistics={statistics} period={period} />
    </div>
  )
}
