'use client'

import { useState } from 'react'
import type { BgpPrefixDetail } from '@/types/bgp'
import { upstreamOfPeer } from '@/lib/bgp/scope'
import { HEAD, NOTE, PANEL, Pending, TABLE, useInsight, type Change } from './insight-data'
import { formatMoment } from '@/lib/time-zone'
import { HandoverBadge } from './handover'
import { viaLabel } from './state'

function metric(n: number | null | undefined, unit: string) {
  return n == null ? '—' : Number(n.toFixed(1)) + unit
}

export function ProbeMatrix({ detail }: { detail: BgpPrefixDetail }) {
  const data = useInsight('performance', { id: detail.id })
  const [selected, setSelected] = useState('')
  const monitor = data?.monitors.find(m => m.id === selected) ?? data?.monitors[0]
  return <section className={PANEL}>
    <div className={HEAD}>
      <div>
        <h2 className="text-sm font-medium">Probe comparison</h2>
        <p className={NOTE}>Monitor averages over 15 minutes · Latest saved trace · Current BGP upstreams</p>
      </div>
      {monitor && <select className="max-w-full rounded-lg bg-muted px-3 py-2 text-sm" aria-label="Monitor to compare" value={monitor.id} onChange={e => setSelected(e.target.value)}>
        {data?.monitors.map(m => <option key={m.id} value={m.id}>{m.name}</option>)}
      </select>}
    </div>
    {!data ? <Pending failed={data === null} /> : <>
      <div className="mt-2 overflow-x-auto">
        <table className={TABLE}>
          <thead><tr>{['Probe', 'ASN', 'Latency', 'Loss', 'Hops', 'Upstream', 'Connection', 'Trace time'].map(k => <th key={k}>{k}</th>)}</tr></thead>
          <tbody>{detail.home.vantages.map(v => {
            const probe = v.kind === 'server' ? 'local' : v.id
            const reading = data.rows.find(r => r.id === monitor?.id && r.probe === probe && r.period === 0)
            const trace = monitor ? v.traces.find(t => t.address === monitor.address) : v.traces[0]
            const upstreams = [...new Set(v.routes.map(upstreamOfPeer).filter(n => n !== null))]
            return <tr key={v.id}>
              <td className="font-medium">{v.name}</td>
              <td className="font-mono text-xs">{v.asns.map(n => 'AS' + n).join(', ') || '—'}</td>
              <td className="whitespace-nowrap">{metric(reading?.latency, ' ms')}</td>
              <td className={reading?.loss ? 'text-signal-moderate' : ''}>{metric(reading?.loss, '%')}</td>
              <td>{trace?.hops.at(-1)?.hop ?? '—'}{trace && !trace.reached && ' (partial)'}</td>
              <td>{upstreams.map(viaLabel).join(', ') || '—'}</td>
              <td>{trace?.hops.length ? <HandoverBadge handover={trace.handover} names={detail.asNames} probe={v.name} /> : '—'}</td>
              <td className="text-xs text-muted-foreground">{trace ? formatMoment(new Date(trace.at)) : '—'}</td>
            </tr>
          })}</tbody>
        </table>
      </div>
      <p className={NOTE + ' mt-3'}>{!monitor && 'No monitor currently resolves inside this prefix. '}A dash means no matching measurement, trace or route.</p>
    </>}
  </section>
}

export function Impact({ event }: { event: Change }) {
  const data = useInsight('performance', { id: event.prefixId, at: String(event.at) })
  if (!data) return <Pending failed={data === null} />
  const matches = data.monitors.flatMap(m => data.probes.flatMap(p => {
    const rows = data.rows.filter(r => r.id === m.id && r.probe === p.id)
    return rows.length ? [{ m, p, before: rows.find(r => !r.period), after: rows.find(r => r.period) }] : []
  }))
  const comparable = matches.filter(row => row.before && row.after)
  const higher = comparable.filter(({ before, after }) =>
    (before?.latency != null && after?.latency != null && after.latency > before.latency) ||
    (before?.loss != null && after?.loss != null && after.loss > before.loss))
  return <div className="rounded-xl bg-muted/40 p-4">
    <h4 className="text-sm font-medium">Monitor impact · {data.monitors.length} in this prefix</h4>
    <p className={NOTE}>15 minutes before → 15 minutes after. Current address matches only. Timing alone cannot establish cause.</p>
    {comparable.length > 0 && <p className="mt-2 text-xs text-foreground">
      Higher latency or loss on {new Set(higher.map(row => row.m.id)).size} of {new Set(comparable.map(row => row.m.id)).size} comparable monitors.
      {event.previous && event.path && ' AS path length ' + event.previousLength + ' to ' + event.pathLength + '.'}
    </p>}
    {matches.length === 0 ? <p className="mt-3 text-sm">No matching readings in this window.</p> :
      <div className="overflow-x-auto"><table className={TABLE}>
        <thead><tr><th>Monitor</th><th>Probe</th><th>Latency</th><th>Packet loss</th><th>Samples</th></tr></thead>
        <tbody>{matches.map(({ m, p, before, after }) => <tr key={m.id + p.id}>
          <td>{m.name}</td><td>{p.name}</td>
          <td className="whitespace-nowrap">{metric(before?.latency, ' ms')} → {metric(after?.latency, ' ms')}</td>
          <td className="whitespace-nowrap">{metric(before?.loss, '%')} → {metric(after?.loss, '%')}</td>
          <td>{before?.count ?? 0} → {after?.count ?? 0}</td>
        </tr>)}</tbody>
      </table></div>}
  </div>
}
