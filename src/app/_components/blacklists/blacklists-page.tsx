'use client'

import { useState } from 'react'
import { ChevronDown, Plus, RefreshCw } from 'lucide-react'
import { Badge, type BadgeTone } from '@/components/arc/badge/badge'
import { Button } from '@/components/arc/button/button'
import { EmptyState } from '@/components/arc/empty-state/empty-state'
import { blacklistStanding, type BlacklistStanding } from '@/lib/probes/blacklist/standing'
import { monitorMenuItems, type MonitorActions } from '../monitors/menu'
import { LastCheck } from '../monitors/last-check'
import { RowMenu } from '../monitors/row-menu'
import { PANE, PANE_ACTION, PANE_ACTIONS, PANE_HEADER, PANE_TITLE } from '../dashboard/pane-layout'
import { Masked } from '../privacy/masked'
import { BlacklistPanel } from '../targets/blacklist-panel'
import { cn } from '@/lib/utils'
import type { LatestMeasurement, Target } from '@/types/probe'

const ICON = { size: 16, strokeWidth: 1.75, 'aria-hidden': true } as const

const STANDING_TONE: Record<BlacklistStanding['state'], BadgeTone> = {
  clean: 'success',
  listed: 'danger',
  unchecked: 'neutral',
  error: 'warning',
}

interface BlacklistsPageProps {
  /** Only the blacklist monitors. */
  targets: Target[]
  latest: Record<string, LatestMeasurement>
  loading: boolean
  readOnly: boolean
  /** The ids being checked right now, for their buttons. */
  checking: ReadonlySet<string>
  onAdd: () => void
  onCheckNow: (id: string) => void
  /** Open the monitor's own page, which has the history of checks. */
  onOpen: (id: string) => void
  actions: MonitorActions
}

/**
 * Blacklist checks, in a section of their own: they are about the reputation
 * of what mail is sent from, not about uptime or latency. One row for each,
 * which opens to where it is listed and how to ask for removal.
 */
export function BlacklistsPage({ targets, latest, loading, readOnly, checking, onAdd, onCheckNow, onOpen, actions }: BlacklistsPageProps) {
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set())
  const toggle = (id: string) =>
    setOpen(held => {
      const next = new Set(held)
      if (!next.delete(id)) next.add(id)
      return next
    })

  const addButton = readOnly ? null : (
    <span className={PANE_ACTION}>
      <Button type="button" variant="secondary" size="sm" className="w-full" onClick={onAdd}>
        <Plus {...ICON} />
        Add blacklist check
      </Button>
    </span>
  )

  return (
    <div className={PANE}>
      <header className={PANE_HEADER}>
        <div className="min-w-0">
          <h1 className={PANE_TITLE}>Blacklists</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Are your mail servers or domains on a spam blocklist? Each check asks public lists every few hours.
          </p>
        </div>
        <div className={PANE_ACTIONS}>{addButton}</div>
      </header>

      <section className="overflow-hidden rounded-3xl border border-border bg-card text-foreground" aria-label="Blacklist checks">
        {loading ? (
          <p className="p-6 text-sm text-muted-foreground" role="status">Loading</p>
        ) : targets.length === 0 ? (
          <div className="p-6">
            <EmptyState
              title="No blacklist checks yet"
              description={
                readOnly
                  ? 'Ask an admin or editor to add one.'
                  : 'A blacklist check asks public spam blocklists whether an IP address, a range of up to 256 addresses or a domain is listed, so you hear that mail from it is being refused before your users do.'
              }
              action={
                readOnly ? undefined : (
                  <Button type="button" onClick={onAdd}>
                    <Plus {...ICON} />
                    Add blacklist check
                  </Button>
                )
              }
            />
          </div>
        ) : (
          <ul className="divide-y divide-border">
            {targets.map(target => {
              const reading = latest[target.id]
              const standing = blacklistStanding(reading?.details?.blacklist)
              const paused = target.status === 'paused'
              const expanded = open.has(target.id)
              const panelId = `blacklist-${target.id}`
              const checked = reading?.details?.blacklist?.checked
              return (
                <li key={target.id} className={cn(target.deleting && 'pointer-events-none opacity-50 grayscale')} aria-busy={target.deleting || undefined}>
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-2 px-3 py-3 @3xl/main:px-4">
                    <button
                      type="button"
                      onClick={() => toggle(target.id)}
                      aria-expanded={expanded}
                      aria-controls={panelId}
                      className="flex min-w-0 flex-1 basis-56 cursor-pointer items-center gap-2.5 rounded-xl text-left outline-none focus-visible:ring-2 focus-visible:ring-(--focus-color)"
                    >
                      <ChevronDown
                        size={16}
                        strokeWidth={1.75}
                        aria-hidden="true"
                        className={cn('shrink-0 text-muted-foreground transition-transform', !expanded && '-rotate-90')}
                      />
                      <span className="min-w-0">
                        <span className="block truncate font-medium text-foreground"><Masked text value={target.name} /></span>
                        <span className="block truncate font-mono text-xs text-muted-foreground"><Masked value={target.host} /></span>
                      </span>
                    </button>

                    <div className="flex items-center gap-2">
                      <Badge size="sm" tone={STANDING_TONE[standing.state]} icon={<span className="size-1.5 rounded-full bg-current" />}>
                        {standing.label}
                      </Badge>
                      {paused && <Badge size="sm">Paused</Badge>}
                    </div>

                    <p className="w-28 text-xs text-muted-foreground tabular-nums">
                      {reading ? <>Checked <LastCheck at={reading.timestamp} /></> : 'Not checked'}
                    </p>
                    <p className="w-24 text-xs text-muted-foreground tabular-nums">
                      {checked === undefined ? '' : `${checked} list${checked === 1 ? '' : 's'}`}
                    </p>

                    <div className="flex items-center gap-1">
                      {!readOnly && (
                        <Button
                          type="button"
                          variant="secondary"
                          size="sm"
                          loading={checking.has(target.id)}
                          disabled={checking.has(target.id) || paused || target.deleting}
                          onClick={() => onCheckNow(target.id)}
                        >
                          <RefreshCw {...ICON} />
                          Check now
                        </Button>
                      )}
                      <RowMenu label={`Actions for ${target.name}`} items={monitorMenuItems(target, { ...actions, open: onOpen })} />
                    </div>
                  </div>

                  {expanded && (
                    <div id={panelId} className="border-t border-border bg-background px-3 py-4 @3xl/main:px-4">
                      <BlacklistPanel latest={reading} statistics={null} points={[]} config={target.probeConfig} compact />
                    </div>
                  )}
                </li>
              )
            })}
          </ul>
        )}
      </section>
    </div>
  )
}
