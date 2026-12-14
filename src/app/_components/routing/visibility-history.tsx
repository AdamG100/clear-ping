'use client'

import { useState } from 'react'
import SegmentedControl from '@/components/arc/segmented-control/segmented-control'
import type { BgpPrefixSummary } from '@/types/bgp'
import { displayTimeZone, displayLocale } from '@/lib/time-zone'
import { HEAD, NOTE, PANEL, Pending, useInsight } from './insight-data'

const palette = ['var(--accent)', '#2db8a2', '#ad89f5', '#efaa54', '#61758d']
const sum = (values: number[]) => values.reduce((a, b) => a + b, 0)

export function VisibilityHistory({ prefix }: { prefix: BgpPrefixSummary }) {
  const [days, setDays] = useState('1')
  const [focus, setFocus] = useState<number | null>(null)
  const data = useInsight('history', { id: prefix.id, days })
  const bins = data?.bins ?? []
  const current = focus === null ? bins.at(-1) : bins.find(b => b.at === focus)
  const samples = bins.filter(b => b.total > 0)
  const totals = new Map<number, number>()
  for (const b of bins) for (const [k, n] of Object.entries(b.carriers)) totals.set(+k, (totals.get(+k) ?? 0) + n)
  const top = [...totals].sort((a, b) => b[1] - a[1]).slice(0, 4).map(([asn]) => asn)
  const max = Math.max(1, ...bins.map(b => b.withdrawals))
  const time = (at: number, full = false) => new Date(at).toLocaleString(displayLocale(), {
    timeZone: displayTimeZone() ?? undefined, ...(days !== '1' || full ? { day: 'numeric', month: 'short' } : {}),
    ...(days === '1' || full ? { hour: '2-digit', minute: '2-digit' } : {}),
  })
  const width = 960
  const span = Number(days) * 86400000
  const x = (at: number) => Math.max(0, width * (at - (data?.start ?? 0)) / span)
  const bar = width * (data?.step ?? 1) / span
  const y = (seen: number, total: number) => 104 - 100 * seen / total
  const withdrawals = sum(bins.map(b => b.withdrawals))
  const selectedTotal = sum(Object.values(current?.carriers ?? {}))
  return (
    <section className={PANEL}>
      <div className={HEAD}>
        <div>
          <h2 className="text-sm font-medium">Visibility &amp; withdrawals</h2>
          <p className={NOTE}>{prefix.prefix} · {days === '1' ? '5-minute' : days === '7' ? 'Hourly' : '4-hour'} intervals · {withdrawals.toLocaleString()} withdrawal updates</p>
        </div>
        <SegmentedControl label="History range" value={days} onValueChange={value => { setDays(value); setFocus(null) }} options={[
          { value: '1', label: '24h' }, { value: '7', label: '7d' }, { value: '30', label: '30d' },
        ]} />
      </div>
      {!data ? <Pending failed={data === null} /> : (
        <>
          <div className="mt-4 flex flex-wrap gap-x-5 gap-y-1 text-xs tabular-nums">
            <span className="text-muted-foreground">{current ? time(current.at, true) : focus !== null ? time(focus, true) : 'Awaiting first snapshot'}</span>
            <span className="text-signal-perfect">{current?.total ? (100 * current.seen / current.total).toFixed(1) + '% visible' : 'No visibility sample'}</span>
            <span className="text-signal-moderate">{current?.withdrawals ?? 0} withdrawals</span>
          </div>
          <div className="relative mt-4 pl-10">
            {['100%', '50%', '0%'].map((label, i) => <span key={label} className="absolute left-0 text-[10px] text-muted-foreground" style={{ top: i * 50 }}>{label}</span>)}
            <svg viewBox="0 0 960 180" preserveAspectRatio="none" className="h-[180px] w-full touch-pan-y" role="slider" tabIndex={0}
              aria-label="Explore peer visibility, withdrawal counts and upstream share"
              aria-valuemin={0} aria-valuemax={Math.max(0, bins.length - 1)}
              aria-valuenow={current ? bins.indexOf(current) : 0}
              aria-valuetext={current ? time(current.at, true) + ', ' + current.seen + ' of ' + current.total + ' peer observations, ' + current.withdrawals + ' withdrawals' : 'No observations'}
              onKeyDown={event => {
                if (!['ArrowRight', 'ArrowLeft', 'Home', 'End'].includes(event.key) || !bins.length) return
                event.preventDefault()
                const index = current ? bins.indexOf(current) : 0
                const next = event.key === 'Home' ? 0 : event.key === 'End' ? bins.length - 1 : index + (event.key === 'ArrowRight' ? 1 : -1)
                setFocus(bins[Math.max(0, Math.min(bins.length - 1, next))].at)
              }}
              onPointerLeave={() => setFocus(null)}
              onPointerMove={e => {
                const rect = e.currentTarget.getBoundingClientRect()
                const at = data.start + span * (e.clientX - rect.left) / rect.width
                setFocus(Math.floor(at / data.step) * data.step)
              }}>
              {[4, 54, 104, 144].map(line => <path key={line} d={`M0 ${line}H960`} stroke="var(--border)" strokeDasharray="4 4" />)}
              {bins.map((b, i) => {
                const prev = bins[i - 1]
                const total = sum(Object.values(b.carriers))
                const left = Math.min(x(b.at), width - Math.max(2, bar))
                const height = b.withdrawals ? Math.max(2, 32 * b.withdrawals / max) : 0
                const counts = top.map(asn => b.carriers[asn] ?? 0)
                return <g key={b.at}>
                  {b.total > 0 && <>
                    <rect x={left} width={bar + 0.3} y={y(b.seen, b.total)} height={104 - y(b.seen, b.total)} fill="var(--signal-perfect)" opacity=".09" />
                    {prev?.total && prev.at + data.step === b.at ? <line x1={x(prev.at)} y1={y(prev.seen, prev.total)} x2={left} y2={y(b.seen, b.total)} stroke="var(--signal-perfect)" strokeWidth="2.5" /> : <circle cx={left} cy={y(b.seen, b.total)} r="3" fill="var(--signal-perfect)" />}
                  </>}
                  <rect x={left} y={144 - height} width={Math.max(1, bar - 1)} height={height} fill="var(--signal-moderate)" />
                  {total > 0 && [...counts, total - sum(counts)].map((n, j) => <rect key={j} x={left} width={bar + .5} y={154 + 26 * sum(counts.slice(0, j)) / total} height={26 * n / total} fill={palette[j === counts.length ? 4 : j]} />)}
                </g>
              })}
              {current && <path d={`M${x(current.at)} 0V180`} stroke="currentColor" opacity=".45" strokeDasharray="3 3" />}
            </svg>
            <div className="mt-1 flex justify-between text-[10px] text-muted-foreground">{[0, .25, .5, .75, 1].map(n => <span key={n}>{time(data.start + n * span)}</span>)}</div>
          </div>
          <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
            <span className="font-medium">Upstream share</span>
            {[...top, ...(totals.size > 4 ? [-1] : [])].map((asn, i) => {
              const n = asn < 0 ? selectedTotal - sum(top.map(k => current?.carriers[k] ?? 0)) : current?.carriers[asn] ?? 0
              return <span key={asn} className="inline-flex items-center gap-1.5"><span className="size-2 rounded-full" style={{ background: palette[i] }} />{asn < 0 ? 'Other' : asn ? 'AS' + asn : 'Direct'} {selectedTotal ? Math.round(100 * n / selectedTotal) + '%' : '—'}</span>
            })}
          </div>
          <p className={NOTE}>Percentages reflect collector routes. {samples.length < 2 ? 'History is building. Snapshots are recorded every five minutes.' : 'Gaps indicate missing samples.'}</p>
        </>
      )}
    </section>
  )
}
