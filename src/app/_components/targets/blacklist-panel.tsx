import { ExternalLink } from 'lucide-react'
import { Alert } from '@/components/arc/alert/alert'
import { Badge } from '@/components/arc/badge/badge'
import { formatInZone } from '@/lib/time-zone'
import { DEFAULT_BLACKLIST_HOURS } from '@/lib/probes/blacklist/cadence'
import { Lookups } from './domain-panel'
import { SNDS_HINT } from './use-snds'
import { Masked } from '../privacy/masked'
import type { DataPoint, LatestMeasurement, ProbeConfig, TargetStatistics } from '@/types/probe'

/**
 * A blacklist monitor's page: where the address or domain is listed, with the
 * codes the lists answered, the reason they give and where to ask for removal,
 * how many lists have it clean, and the lists that could not be asked.
 *
 * A check has no round trip worth timing and no packets to lose, so this takes
 * the place of the timing and loss cards and the latency chart other monitors have.
 */

interface BlacklistPanelProps {
  latest: Omit<LatestMeasurement, 'byFamily'> | undefined
  statistics: TargetStatistics | null
  points: DataPoint[]
  config: ProbeConfig | undefined
  /** In a row of the Blacklists page: only where it is listed, without the history of checks. */
  compact?: boolean
}

export function BlacklistPanel({ latest, statistics, points, config, compact }: BlacklistPanelProps) {
  const reading = latest?.details?.blacklist
  const hours = config?.checkHours ?? DEFAULT_BLACKLIST_HOURS
  const listedLists = new Set(reading?.listed.map(each => each.list)).size
  const clean = reading ? Math.max(0, reading.checked - listedLists) : 0

  return (
    <div className="space-y-4 @2xl/main:space-y-6">
      {!reading && (
        <Alert tone="info" title="Not checked yet">
          The lists are asked every {hours} hour{hours === 1 ? '' : 's'}, and Measure now asks them straight away. If every list
          refuses to answer, the monitor stays grey rather than going down: Spamhaus does not answer public resolvers, so give
          the monitor a Spamhaus DQS key or a DNS server of your own in its settings.
        </Alert>
      )}

      {reading && reading.listed.length > 0 && (
        <Alert tone="danger" title={`Listed on ${listedLists} list${listedLists === 1 ? '' : 's'}`}>
          Mail from it may be refused or sent to spam. Ask each list for removal once the cause is fixed.
        </Alert>
      )}

      {reading && (
        <section className="rounded-3xl border border-border bg-card px-4 py-5 @2xl/main:px-6">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="text-sm font-medium text-foreground">Blocklists</h2>
            {latest && (
              <p className="text-xs text-muted-foreground">
                Last checked {formatInZone(latest.timestamp, 'en-US', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}
              </p>
            )}
          </div>

          <p className="mt-3 flex flex-wrap items-baseline gap-x-3 gap-y-1">
            <span className="text-4xl font-medium tabular-nums" style={{ color: reading.listed.length > 0 ? 'var(--danger)' : 'var(--success)' }}>
              {clean}
            </span>
            <span className="text-sm text-foreground">
              list{clean === 1 ? '' : 's'} clean of {reading.checked}
              {reading.addresses > 1 ? `, for ${reading.addresses} addresses` : ''}
            </span>
          </p>

          {reading.listed.length > 0 && (
            <ul className="mt-5 divide-y divide-border border-t border-border" aria-label="Where it is listed">
              {reading.listed.map((each, index) => (
                <li key={`${each.list}-${each.address ?? ''}-${index}`} className="flex flex-wrap items-start justify-between gap-x-6 gap-y-2 py-3">
                  <div className="min-w-0 space-y-1">
                    <p className="flex flex-wrap items-center gap-2 text-sm font-medium text-foreground">
                      {each.name}
                      {each.address && <span className="font-mono text-xs font-normal text-muted-foreground"><Masked value={each.address} /></span>}
                      {each.codes.map(code => <Badge key={code} size="sm" tone="danger">{code}</Badge>)}
                    </p>
                    {each.meaning && each.meaning.length > 0 && <p className="text-sm text-foreground">{each.meaning.join('. ')}</p>}
                    {each.reason && <p className="break-words text-sm text-muted-foreground">{each.reason}</p>}
                  </div>
                  {each.url && (
                    <a
                      href={each.url}
                      target="_blank"
                      rel="noreferrer noopener"
                      className="inline-flex shrink-0 items-center gap-1 text-sm font-medium text-accent hover:underline"
                    >
                      Request removal
                      <ExternalLink size={14} strokeWidth={1.75} aria-hidden="true" />
                    </a>
                  )}
                </li>
              ))}
            </ul>
          )}
          {reading.more ? <p className="mt-3 text-xs text-muted-foreground">{reading.more} more entries are not shown.</p> : null}

          {reading.sndsKeyMissing && <p className="mt-4 text-xs text-muted-foreground">{SNDS_HINT}.</p>}

          {reading.unchecked.length > 0 && (
            <details className="mt-5 border-t border-border pt-4 text-sm text-muted-foreground">
              <summary className="cursor-pointer">
                {reading.unchecked.length} list{reading.unchecked.length === 1 ? '' : 's'} could not be checked
              </summary>
              <p className="mt-2">
                These are not counted as listed or as clean. Spamhaus and some other lists refuse queries that come through a
                public resolver, or from one that has asked too much: a Spamhaus DQS key, or a DNS server of your own, set in the
                monitor&apos;s settings, fixes that.
              </p>
              <ul className="mt-2 space-y-1">
                {reading.unchecked.map(each => (
                  <li key={each.list}><span className="text-foreground">{each.name}</span>: {each.why}</li>
                ))}
              </ul>
            </details>
          )}
        </section>
      )}

      {!compact && (
        <Lookups
          points={points}
          statistics={statistics}
          noun="check"
          answered="clean"
          caption={`The lists are asked every ${hours} hour${hours === 1 ? '' : 's'}`}
        />
      )}
    </div>
  )
}
