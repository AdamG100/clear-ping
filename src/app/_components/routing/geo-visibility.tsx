'use client'

import { useState } from 'react'
import type { Scope } from '@/lib/bgp/scope'
import { countryName, countryRegion } from '@/lib/bgp/countries'
import { collectorInfo } from '@/lib/bgp/collectors'
import type { BgpPeerRoute, BgpRegion, BgpUpdate } from '@/types/bgp'
import { shareColor } from './region-visibility'
import { HEAD, NOTE, PANEL } from './insight-data'
// Public domain Natural Earth 1:110m countries, simplified to integer SVG coordinates.
// https://www.naturalearthdata.com/downloads/110m-cultural-vectors/110m-admin-0-countries/
import world from './world.json'

export function GeoVisibility({ peers, scope, onScope, updates }: { updates: BgpUpdate[]; peers: BgpPeerRoute[]; scope: Scope; onScope: (scope: Scope) => void }) {
  const [hover, setHover] = useState('')
  const [withdrawals, setWithdrawals] = useState(false)
  const counts = new Map<string, number>()
  const places = new Map(peers.map(peer => [peer.collector.toUpperCase() + '|' + peer.peer, peer.country]))
  for (const u of updates) {
    if (u.kind !== 'withdraw') continue
    const code = places.get(u.collector.toUpperCase() + '|' + u.peer) ?? collectorInfo(u.collector).country
    counts.set(code, (counts.get(code) ?? 0) + 1)
  }
  const countries = new Map<string, { seen: number; total: number; region: BgpRegion }>()
  for (const peer of peers) {
    const row = countries.get(peer.country) ?? { seen: 0, total: 0, region: peer.region }
    row.total++
    if (peer.route) row.seen++
    countries.set(peer.country, row)
  }
  if (withdrawals) {
    for (const code of counts.keys()) {
      if (!countries.has(code)) countries.set(code, { seen: 0, total: 0, region: countryRegion(code) })
    }
  }
  const color = (code: string) => {
    if (withdrawals) return counts.has(code) ? 'var(--signal-moderate)' : 'var(--surface-muted)'
    const row = countries.get(code)
    return row ? shareColor(row) : 'var(--surface-muted)'
  }
  const sorted = [...countries].sort((a,b) => withdrawals ? (counts.get(b[0]) ?? 0) - (counts.get(a[0]) ?? 0) : b[1].total - b[1].seen - (a[1].total - a[1].seen) || b[1].total - a[1].total)
  const choose = (country: string) => {
    const row = countries.get(country)
    if (row) onScope({ ...scope, region: country === scope.country ? null : row.region, country: country === scope.country ? null : country })
  }
  const describe = (key: string) => {
    const row = countries.get(key)
    if (key && withdrawals) return countryName(key) + ' / ' + (counts.get(key) ?? 0) + ' withdrawals'
    return row ? countryName(key) + ' · ' + row.seen + ' / ' + row.total + ' peers reporting' : 'Select a country to filter routes and peers.'
  }
  return <section className={PANEL}>
    <div className="grid items-center gap-5 @4xl/main:grid-cols-[minmax(0,1fr)_16rem]">
      <div>
        <div className={HEAD}>
          <h2 className="text-sm font-medium">Global visibility</h2>
          <button type="button" aria-pressed={withdrawals} className="cursor-pointer rounded-full border border-border px-3 py-1.5 text-xs aria-pressed:bg-primary/15" onClick={() => setWithdrawals(!withdrawals)}>Withdrawals (24h)</button>
        </div>
        <p className={NOTE}>{describe(hover || scope.country || '')}</p>
        <svg viewBox="0 0 1080 465" className="mt-2 w-full" aria-label="Collector peer visibility by country">
          {Object.entries(world).map(([code, path]) => {
            const row = countries.get(code)
            const highlighted = hover === code || scope.country === code
            return <path key={code} d={path} fill={color(code)} fillRule="evenodd"
              opacity={row && !highlighted && (scope.country || (scope.region && scope.region !== row.region)) ? .35 : 1}
              stroke={highlighted ? 'currentColor' : 'var(--surface)'} strokeWidth={highlighted ? 2 : .9}
              className={row ? 'cursor-pointer transition-opacity' : undefined}
              onPointerEnter={() => setHover(row ? code : '')} onPointerLeave={() => setHover('')} onClick={() => choose(code)}>
              {row && <title>{describe(code)}</title>}
            </path>
          })}
        </svg>
        {withdrawals ? <p className={NOTE}>Orange marks withdrawal updates in the latest 2,000 messages over 24 hours.</p> : <div className="flex flex-wrap gap-x-4 gap-y-2 text-xs">
          <span className="text-signal-perfect">● 80–100%</span><span className="text-signal-moderate">● 10–79%</span>
          <span className="text-signal-critical">● Below 10%</span><span className="text-muted-foreground">● No peers</span>
        </div>}
      </div>
      <div>
        <h3 className="text-sm font-medium">Countries · {countries.size}</h3>
        <p className={NOTE}>{withdrawals ? 'Most withdrawals first' : 'Most missing routes first'}</p>
        <div className="mt-2 max-h-64 overflow-y-auto">
          {sorted.map(([code, row]) => <button key={code} type="button" aria-pressed={code === scope.country}
            className="flex w-full cursor-pointer items-center gap-2 rounded-lg px-2 py-2 text-left text-xs hover:bg-muted aria-pressed:bg-primary/15"
            onClick={() => choose(code)} onMouseEnter={() => setHover(code)} onMouseLeave={() => setHover('')}>
            <span className="size-2 shrink-0 rounded-full" style={{ background: color(code) }} />
            <span className="truncate">{countryName(code)}</span>
            <span className="ml-auto shrink-0 font-mono">{withdrawals ? counts.get(code) ?? 0 : row.seen + ' / ' + row.total}</span>
          </button>)}
        </div>
      </div>
    </div>
    <p className={NOTE + ' mt-3'}>Locations use collector exchanges or peer registration countries. A missing route alone does not confirm a withdrawal.</p>
  </section>
}
