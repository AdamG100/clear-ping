'use client'

import { useState } from 'react'
import { Badge, type BadgeTone } from '@/components/arc/badge/badge'
import { Button } from '@/components/arc/button/button'
import { displayLocale, displayTimeZone } from '@/lib/time-zone'
import { FIELD, HEAD, NOTE, PANEL, Pending, useInsight } from './insight-data'
import { Impact } from './probe-matrix'

const tones: Record<string, BadgeTone> = {
  'Unexpected origin': 'danger', Withdrawal: 'danger', 'Origin change': 'warning', 'Upstream change': 'warning',
  Diversion: 'warning', 'Probe route': 'info', Normal: 'success', Announcement: 'info',
}

export function EventFeed({ id = '', compact = false, asn, onOpen }: { id?: string; compact?: boolean; asn?: number; onOpen: (id: string) => void }) {
  const events = useInsight('events', { id })
  const [query, setQuery] = useState('')
  const [kind, setKind] = useState('')
  const [open, setOpen] = useState('')
  const [limit, setLimit] = useState(25)
  const filtered = events?.filter(e => {
    if (asn && ![e.previous, e.path].some(value => value.split(' ').includes(String(asn))) && !new RegExp('AS' + asn + '(?![0-9])').test(e.message)) return false
    const text = [e.message, e.kind, e.prefix, e.label, e.peer, e.path, e.previous].join(' ').toLowerCase()
    return (!kind || e.kind === kind) && text.includes(query.trim().toLowerCase().replace(/^as(?=\d)/, ''))
  }) ?? []
  const shown = filtered.slice(0, compact ? 5 : limit)
  return <section className={PANEL}>
    <div className={HEAD}>
      <div>
        <h2 className="text-sm font-medium">{asn ? 'Watched routes involving AS' + asn : compact ? 'Recent changes' : 'Routing events'}</h2>
        <p className={NOTE}>Latest 200 changes within 14 days · Latest 500 updates per prefix within 48 hours</p>
      </div>
      {!compact && <div className="flex flex-wrap gap-2">
        <input aria-label="Search events" type="search" className={FIELD} placeholder="Prefix, ASN, peer or text" value={query} onChange={e => setQuery(e.target.value)} />
        <select className={FIELD} aria-label="Event type" value={kind} onChange={e => setKind(e.target.value)}>
          <option value="">All event types</option>
          {[...new Set([...(events ?? []).map(e => e.kind), kind])].filter(Boolean).sort().map(k => <option key={k}>{k}</option>)}
        </select>
      </div>}
    </div>
    {!events ? <Pending failed={events === null} /> : !shown.length ? <p className="mt-5 text-sm text-muted-foreground">No matching events in the retained history.</p> :
      <div className="mt-4 divide-y divide-border">{shown.map(event => (
        <div key={event.key} className="space-y-3 py-3">
          <div className="grid items-center gap-2 @4xl/main:grid-cols-[9rem_9rem_minmax(0,1fr)_auto]">
            <time className="text-xs tabular-nums text-muted-foreground">{new Date(event.at).toLocaleString(displayLocale(), { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit', timeZone: displayTimeZone() ?? undefined })}</time>
            <div><Badge size="sm" tone={tones[event.kind] ?? 'neutral'}>{event.kind}</Badge></div>
            <div className="min-w-0 break-words text-xs">
              <button type="button" className="cursor-pointer font-mono text-sm text-primary hover:underline" onClick={() => onOpen(event.prefixId)}>{event.prefix}</button> {event.label}
              <p className={NOTE}>{event.message}{event.peer && ' · ' + event.peer}</p>
              {!compact && event.previous && <p className="font-mono text-muted-foreground">Before · {event.previous}</p>}
              {!compact && event.path && <p className="font-mono">After · {event.path}</p>}
            </div>
            <Button size="sm" variant="secondary" aria-expanded={open === event.key} onClick={() => setOpen(open === event.key ? '' : event.key)}>{open === event.key ? 'Hide impact' : 'Monitor impact'}</Button>
          </div>
          {open === event.key && <Impact event={event} />}
        </div>
      ))}</div>}
    {!compact && filtered.length > limit && <Button variant="secondary" size="sm" onClick={() => setLimit(n => n + 25)}>Show more · {filtered.length - limit} remaining</Button>}
  </section>
}
