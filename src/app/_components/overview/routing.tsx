'use client'

import { memo } from 'react'
import { ChevronRight } from 'lucide-react'
import { Button } from '@/components/arc/button/button'
import type { BgpPrefixSummary } from '@/types/bgp'
import { cn } from '@/lib/utils'
import { asLabel, CONNECTION_LABEL, STATE_LABEL, STATE_TONE } from '../routing/state'
import { useRoutingGlance } from '../routing/use-bgp'
import { Pill } from '../monitors/status-pill'
import { NOTE_CELL, PANEL, PanelHeader, PILL_CELL, PILL_ROW, TEXT_CELL } from './panel'
import { ICON } from './text'

/**
 * Routing on the overview: each watched prefix and how it stands, those not
 * carried as normal first, with why. Shown only while Routing is on and
 * watching something; the routing page has the rest.
 */

const SHOWN = 6

const troubled = (prefix: BgpPrefixSummary) => prefix.status.state !== 'normal' && prefix.status.state !== 'learning'

const PrefixRow = memo(function PrefixRow({
  id,
  prefix,
  state,
  about,
  note,
  wrong,
  onOpen,
}: {
  id: string
  prefix: string
  state: BgpPrefixSummary['status']['state']
  about: string
  note: string
  wrong: boolean
  onOpen: (id: string) => void
}) {
  return (
    <li className="@2xl/main:col-span-full @2xl/main:grid @2xl/main:grid-cols-subgrid">
      <button type="button" onClick={() => onOpen(id)} className={cn(PILL_ROW, '@2xl/main:col-span-full @2xl/main:grid-cols-subgrid')}>
        <span className={PILL_CELL}><Pill label={STATE_LABEL[state]} tone={STATE_TONE[state]} /></span>
        <span className={TEXT_CELL}>
          <span className="block truncate font-mono text-sm font-medium text-foreground">{prefix}</span>
          <span className="block truncate text-xs text-muted-foreground">{about}</span>
        </span>
        <span className={cn(NOTE_CELL, 'max-w-[11rem] truncate text-xs @2xl/main:max-w-[20rem]', wrong ? 'text-destructive' : 'text-muted-foreground')}>{note}</span>
      </button>
    </li>
  )
})

export function RoutingGlance({ onOpenRouting, onOpenPrefix }: { onOpenRouting: () => void; onOpenPrefix: (id: string) => void }) {
  const overview = useRoutingGlance()
  if (!overview?.enabled || overview.prefixes.length === 0) return null

  const names = overview.asNames
  const wrong = overview.prefixes.filter(troubled)
  const shown = [...overview.prefixes].sort((a, b) => Number(troubled(b)) - Number(troubled(a)) || a.prefix.localeCompare(b.prefix)).slice(0, SHOWN)
  const count = overview.prefixes.length

  return (
    <section className={PANEL} aria-labelledby="overview-routing">
      <PanelHeader
        id="overview-routing"
        title="Routing"
        note={`${count} prefix${count === 1 ? '' : 'es'} watched, ${wrong.length > 0 ? `${wrong.length} not carried as normal` : 'all carried as normal'}. ${CONNECTION_LABEL[overview.connection.state]}.`}
        action={
          <Button variant="ghost" size="sm" onClick={onOpenRouting}>
            Open Routing
            <ChevronRight {...ICON} />
          </Button>
        }
      />
      {/* With room the pills share one column as wide as the widest, so the names line up and follow closely. */}
      <ul className="@2xl/main:grid @2xl/main:grid-cols-[auto_minmax(0,1fr)_auto]">
        {shown.map(prefix => {
          const { status } = prefix
          const origin = prefix.baseline?.origins[0] ?? status.origins[0]
          return (
            <PrefixRow
              key={prefix.id}
              id={prefix.id}
              prefix={prefix.prefix}
              state={status.state}
              about={[prefix.label, origin !== undefined ? asLabel(origin, names) : null].filter(Boolean).join(' · ') || 'Origin not known yet'}
              note={troubled(prefix) ? status.reasons[0] : `Seen by ${status.visibility.seen} of ${status.visibility.total} collector peers`}
              wrong={troubled(prefix)}
              onOpen={onOpenPrefix}
            />
          )
        })}
      </ul>
      {count > SHOWN && <p className="border-t border-border px-3 py-3 text-sm text-muted-foreground @3xl/main:px-4">and {count - SHOWN} more on the routing page</p>}
    </section>
  )
}
