'use client'

import { memo } from 'react'
import { ChevronRight } from 'lucide-react'
import { Button } from '@/components/arc/button/button'
import type { OverviewBlacklistListed, OverviewBlacklists } from '@/types/overview'
import { cn } from '@/lib/utils'
import { AddSndsKey } from '../targets/snds-key-button'
import { useSndsSetup } from '../targets/use-snds'
import { Pill } from '../monitors/status-pill'
import { Masked } from '../privacy/masked'
import { NOTE_CELL, PANEL, PanelHeader, PILL_CELL, PILL_ROW, TEXT_CELL } from './panel'
import { ICON, plural } from './text'

/**
 * Blacklists on the overview: how the checks stand on their latest readings,
 * with each one that is listed. They are not part of the uptime and latency
 * above; the Blacklists page has the rest. Shown only while there are checks.
 */

const SHOWN = 5
const NAMES_SHOWN = 2

/** Where the checks stand, in a line: the words, and how it should read. */
export function blacklistHeadline(summary: OverviewBlacklists): { text: string; tone: 'danger' | 'success' | 'neutral'; quiet: string[] } {
  const listed = summary.listed.length
  const quiet = [
    ...(summary.notAnswering > 0 ? [`${summary.notAnswering} not answering`] : []),
    ...(summary.unchecked > 0 && summary.unchecked < summary.checks ? [`${summary.unchecked} not checked yet`] : []),
  ]
  if (listed > 0) return { text: `${plural(summary.checks, 'check')} · ${listed} listed`, tone: 'danger', quiet }
  if (summary.unchecked === summary.checks) return { text: 'Not checked yet', tone: 'neutral', quiet: [] }
  return { text: 'All clean', tone: 'success', quiet }
}

/** "Spamhaus ZEN, SpamCop +1" */
export function listNamesLine(names: string[]): string {
  const shown = names.slice(0, NAMES_SHOWN).join(', ')
  return names.length > NAMES_SHOWN ? `${shown} +${names.length - NAMES_SHOWN}` : shown
}

const CheckRow = memo(function CheckRow({ check, onOpen }: { check: OverviewBlacklistListed; onOpen: (id: string) => void }) {
  return (
    <li className="@2xl/main:col-span-full @2xl/main:grid @2xl/main:grid-cols-subgrid">
      <button type="button" onClick={() => onOpen(check.targetId)} className={cn(PILL_ROW, '@2xl/main:col-span-full @2xl/main:grid-cols-subgrid')}>
        <span className={PILL_CELL}><Pill label={`On ${check.lists}`} tone="danger" /></span>
        <span className={TEXT_CELL}>
          <span className="block truncate text-sm font-medium text-foreground"><Masked value={check.name} text /></span>
          <span className="block truncate text-xs text-muted-foreground">{listNamesLine(check.listNames)}</span>
        </span>
        <span className={cn(NOTE_CELL, 'text-xs text-muted-foreground')}>{plural(check.lists, 'list')}</span>
      </button>
    </li>
  )
})

export function BlacklistsGlance({
  summary,
  onSelectTarget,
  onOpenBlacklists,
}: {
  summary: OverviewBlacklists | null | undefined
  onSelectTarget: (id: string) => void
  onOpenBlacklists: () => void
}) {
  const snds = useSndsSetup()
  if (!summary) return null
  const { text, tone, quiet } = blacklistHeadline(summary)
  const sndsReadings = summary.snds && summary.snds.blocked + summary.snds.red + summary.snds.yellow > 0 ? summary.snds : null
  const sndsParts = sndsReadings
    ? [
        sndsReadings.blocked > 0 ? `${sndsReadings.blocked} on the Blocklist` : null,
        sndsReadings.red > 0 ? `${sndsReadings.red} Red` : null,
        sndsReadings.yellow > 0 ? `${sndsReadings.yellow} Yellow` : null,
      ].filter(Boolean)
    : []
  const shown = summary.listed.slice(0, SHOWN)

  return (
    <section className={PANEL} aria-labelledby="overview-blacklists">
      <PanelHeader
        id="overview-blacklists"
        title="Blacklists"
        note={
          <>
            <span className={cn('font-medium', tone === 'danger' && 'text-destructive', tone === 'success' && 'text-success')}>{text}</span>
            {quiet.length > 0 && <span> · {quiet.join(' · ')}</span>}
          </>
        }
        action={
          <Button variant="ghost" size="sm" onClick={onOpenBlacklists}>
            View blacklists
            <ChevronRight {...ICON} />
          </Button>
        }
      />
      {shown.length > 0 && (
        <ul className="@2xl/main:grid @2xl/main:grid-cols-[auto_minmax(0,1fr)_auto]">
          {shown.map(check => (
            <CheckRow key={check.targetId} check={check} onOpen={onSelectTarget} />
          ))}
        </ul>
      )}
      {summary.listed.length > SHOWN && (
        <p className="border-t border-border px-3 py-3 text-sm text-muted-foreground @3xl/main:px-4">
          <button type="button" onClick={onOpenBlacklists} className="cursor-pointer underline-offset-2 hover:underline">
            +{summary.listed.length - SHOWN} more
          </button>{' '}
          on the Blacklists page
        </p>
      )}
      {sndsReadings && (
        <p className="border-t border-border px-3 py-3 text-sm text-muted-foreground @3xl/main:px-4">
          Microsoft SNDS: {sndsParts.join(', ')}
        </p>
      )}
      {snds.configured === false && (
        <p className="flex flex-wrap items-center gap-x-1 border-t border-border px-3 py-2 text-sm text-muted-foreground @3xl/main:px-4">
          Microsoft SNDS not set up · <AddSndsKey canAdd={snds.canAdd} variant="ghost" />
        </p>
      )}
    </section>
  )
}
