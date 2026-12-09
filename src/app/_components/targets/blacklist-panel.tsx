'use client'

import { useMemo, useState } from 'react'
import { Alert } from '@/components/arc/alert/alert'
import SegmentedControl from '@/components/arc/segmented-control/segmented-control'
import { blacklistItems } from '@/lib/probes/blacklist/address'
import { DEFAULT_BLACKLIST_HOURS } from '@/lib/probes/blacklist/cadence'
import { blacklistRows, countRows, filterRows, summaryOf, type BlacklistFilter } from '@/lib/probes/blacklist/rows'
import { formatInZone } from '@/lib/time-zone'
import { Lookups } from './domain-panel'
import { BlacklistTable } from './blacklist-table'
import { BLACKLISTS, isSndsList } from '@/lib/probes/blacklist/lists'
import { AddSndsKey } from './snds-key-button'
import { useSndsSetup } from './use-snds'
import { useBlacklistHistory } from './use-blacklist-history'
import { Masked } from '../privacy/masked'
import type { DataPoint, LatestMeasurement, ProbeConfig, TargetStatistics } from '@/types/probe'

/**
 * A blacklist monitor's page: how many lists were asked and how many have it,
 * and a table of every list with how it answered, the week of that, and where to
 * ask for removal.
 *
 * A check has no round trip worth timing and no packets to lose, so this takes
 * the place of the timing and loss cards and the latency chart other monitors have.
 */

interface BlacklistPanelProps {
  targetId: string
  /** What the check covers, as stored: addresses, ranges and domains. */
  host: string
  latest: Omit<LatestMeasurement, 'byFamily'> | undefined
  statistics: TargetStatistics | null
  points: DataPoint[]
  config: ProbeConfig | undefined
  /** In a row of the Blacklists page: only where it is listed, without the history of checks. */
  compact?: boolean
}

const FILTERS: { value: BlacklistFilter; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'listed', label: 'Listed' },
  { value: 'clean', label: 'Clean' },
  { value: 'unanswered', label: 'Not answering' },
]

const EMPTY: Record<BlacklistFilter, string> = {
  all: 'No lists were asked.',
  listed: 'It is not listed on any list.',
  clean: 'No list has it clean.',
  unanswered: 'Every list answered.',
}

export function BlacklistPanel({ targetId, host, latest, statistics, points, config, compact }: BlacklistPanelProps) {
  const reading = latest?.details?.blacklist
  const hours = config?.checkHours ?? DEFAULT_BLACKLIST_HOURS
  const rows = useMemo(() => blacklistRows(reading), [reading])
  const counts = useMemo(() => countRows(rows), [rows])
  const summary = useMemo(() => summaryOf(rows), [rows])
  const history = useBlacklistHistory(targetId, latest?.timestamp)
  const [filter, setFilter] = useState<BlacklistFilter>('all')
  const items = useMemo(() => blacklistItems(host), [host])
  const snds = useSndsSetup()
  // Microsoft's lists need a key: until there is one they are shown greyed, not left out.
  const keyRequired = useMemo(
    () => (snds.configured === false && items.some(item => /^\d+\.\d+\.\d+\.\d+/.test(item)) ? BLACKLISTS.filter(isSndsList) : []),
    [snds.configured, items]
  )
  const asked = reading !== undefined && Array.isArray(reading.results)

  return (
    <div className="space-y-4 @2xl/main:space-y-6">
      {!asked && (
        <Alert tone="info" title="Not checked yet">
          The lists are asked every {hours} hour{hours === 1 ? '' : 's'}, and Measure now asks them straight away. If every list
          refuses to answer, the monitor stays grey rather than going down: Spamhaus does not answer public resolvers, so give
          the monitor a Spamhaus DQS key or a DNS server of your own in its settings.
        </Alert>
      )}

      {asked && summary.listed > 0 && (
        <Alert tone="danger" title={`Listed on ${summary.listed} list${summary.listed === 1 ? '' : 's'}`}>
          Mail from it may be refused or sent to spam. Ask each list for removal once the cause is fixed.
        </Alert>
      )}

      {asked && (
        <section className="overflow-hidden rounded-3xl border border-border bg-card" aria-label="Blocklists">
          <div className="space-y-3 px-4 pt-5 @2xl/main:px-6">
            <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
              <h2 className="text-sm font-medium text-foreground">Blocklists</h2>
              {latest && (
                <p className="text-xs text-muted-foreground">
                  Last checked {formatInZone(latest.timestamp, 'en-US', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}
                </p>
              )}
            </div>

            <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-2">
              <p className="text-sm text-foreground">
                <span className="font-medium">{summary.lists} lists</span>
                <span className="text-muted-foreground">
                  {' '}· {summary.ip} IP · {summary.domain} domain
                  {summary.snds ? ' · Microsoft SNDS included' : ''}
                </span>
                {keyRequired.length > 0 && (
                  <span className="text-muted-foreground">
                    {' '}· Microsoft SNDS: key required{' '}
                    <span className="align-middle"><AddSndsKey canAdd={snds.canAdd} variant="ghost" /></span>
                  </span>
                )}
              </p>
              <p className="text-sm font-medium tabular-nums" style={{ color: summary.listed > 0 ? 'var(--danger)' : 'var(--success)' }}>
                {summary.listed > 0 ? `Listed on ${summary.listed} of ${summary.lists}` : `Clean on all ${counts.clean} that answered`}
              </p>
            </div>

            <SegmentedControl
              label="Show"
              value={filter}
              onValueChange={value => setFilter(value as BlacklistFilter)}
              options={FILTERS.map(each => ({
                value: each.value,
                label: each.label,
                accessory: <span className="tabular-nums text-muted-foreground">{counts[each.value] + (each.value === 'all' ? keyRequired.length : 0)}</span>,
              }))}
            />
          </div>

          <div className="mt-3">
            <BlacklistTable
              rows={filterRows(rows, filter)}
              addresses={reading.addresses}
              checkedAt={latest?.timestamp}
              history={history}
              emptyMessage={EMPTY[filter]}
              keyRequired={filter === 'all' && keyRequired.length > 0 ? { lists: keyRequired, canAdd: snds.canAdd } : undefined}
            />
          </div>

          <div className="space-y-3 border-t border-border px-4 py-4 text-sm text-muted-foreground @2xl/main:px-6">
            {items.length > 0 && (
              <details>
                <summary className="cursor-pointer">
                  {reading.addresses} address{reading.addresses === 1 ? '' : 'es and domains'} checked
                </summary>
                <ul className="mt-2 space-y-1 font-mono text-xs">
                  {items.map(item => (
                    <li key={item} className="break-all">
                      <span className="text-foreground"><Masked value={item} /></span>
                      {reading.names?.[item] && <span> {reading.names[item]}</span>}
                    </li>
                  ))}
                </ul>
              </details>
            )}
            {counts.unanswered > 0 && (
              <p>
                Lists that do not answer are not counted as listed or as clean. Spamhaus and some others refuse queries that come
                through a public resolver, or from one that has asked too much: a Spamhaus DQS key, or a DNS server of your own,
                set in the monitor&apos;s settings, fixes that.
              </p>
            )}
          </div>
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
