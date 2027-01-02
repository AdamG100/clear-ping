import { Alert } from '@/components/arc/alert/alert'
import { Badge } from '@/components/arc/badge/badge'
import { Tooltip } from '@/components/arc/tooltip/tooltip'
import { daysLeftAt } from '@/lib/targets/expiry'
import { formatInZone } from '@/lib/time-zone'
import { Countdown, Fact, Term, countdownTone } from './expiry-term'
import type { DataPoint, LatestMeasurement, TargetStatistics } from '@/types/probe'

/**
 * A domain expiry monitor's page: when the registration runs out, who it is
 * with, and whether the lookups that say so are getting answers.
 *
 * A lookup has no round trip worth timing and no packets to lose, so this takes
 * the place of the timing and loss cards and the latency chart other monitors have.
 */

interface DomainPanelProps {
  latest: Omit<LatestMeasurement, 'byFamily'> | undefined
  statistics: TargetStatistics | null
  points: DataPoint[]
}

const sentence = (text: string) => text.charAt(0).toUpperCase() + text.slice(1)

/** Each lookup in the period as one mark: answered or not. */
export function Lookups({ points, statistics, caption = 'The registry is asked twice a day', noun = 'lookup', answered: answeredWord = 'answered' }: Pick<DomainPanelProps, 'points' | 'statistics'> & { caption?: string; noun?: string; answered?: string }) {
  const looked = points.filter(point => point.sampleCount > 0)
  const failed = statistics?.failedProbes ?? looked.filter(point => point.isOnline === false).length
  const count = statistics?.sampleCount ?? looked.length

  return (
    <section className="rounded-3xl border border-border bg-card px-4 py-4 @2xl/main:px-6">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-sm font-medium text-foreground">{sentence(noun)}s</h2>
        <p className="text-xs text-muted-foreground">{caption}</p>
      </div>
      {count === 0 ? (
        <p className="mt-2 text-sm text-muted-foreground">
          No {noun}s in the last 30 days. Use Measure now to take one straight away.
        </p>
      ) : (
        <>
          <p className="mt-1 text-sm text-foreground">
            {count} {noun}{count === 1 ? '' : 's'} in the last 30 days, {failed === 0 ? `all ${answeredWord}` : `${failed} not ${answeredWord}`}
          </p>
          <ol className="mt-3 flex flex-wrap gap-1" aria-label={`${sentence(noun)}s, oldest first`}>
            {looked.map(point => {
              const answered = point.isOnline !== false && (point.packetLoss ?? 0) < 100
              const when = formatInZone(point.timestamp, 'en-US', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })
              return (
                <li key={point.timestamp.getTime()}>
                  <Tooltip content={`${when}: ${answered ? answeredWord : `not ${answeredWord}`}`}>
                    <span
                      role="img"
                      className="block h-5 w-2 rounded-sm"
                      style={{ backgroundColor: answered ? 'var(--success)' : 'var(--danger)' }}
                      aria-label={`${when}, ${answered ? answeredWord : `not ${answeredWord}`}`}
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

export function DomainPanel({ latest, statistics, points }: DomainPanelProps) {
  const domain = latest?.details?.domain
  const failure = latest && !latest.success ? latest.errorMessage : undefined
  const registered = domain && domain.lookup === undefined ? domain : undefined
  // Only read with a registration, which only comes with a reading.
  const asOf = latest?.timestamp.getTime() ?? 0
  // Counted from the lookup that read it, as a domain expiry alert is.
  const daysLeft = registered?.expiresAt !== undefined ? daysLeftAt(registered.expiresAt, asOf) : undefined
  const tone = countdownTone(daysLeft)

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
              <Countdown daysLeft={daysLeft} expiresAt={registered.expiresAt} tone={tone} />
              {registered.registeredAt !== undefined && (
                <Term startedAt={registered.registeredAt} expiresAt={registered.expiresAt} now={asOf} tone={tone} started="Registered" />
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

      <Lookups points={points} statistics={statistics} />
    </div>
  )
}
