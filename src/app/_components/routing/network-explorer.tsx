'use client'

import { useState } from 'react'
import type { BgpOverview } from '@/types/bgp'
import { Button } from '@/components/arc/button/button'
import { FIELD, HEAD, NOTE, PANEL, Pending, OriginBadges, useInsight, type Checks } from './insight-data'
import { asLabel } from './state'
import { EventFeed } from './event-feed'

export function NetworkExplorer({ overview, checks, onOpen, onManage }: {
  overview: BgpOverview; checks: Checks | null | undefined; onOpen: (id: string) => void; onManage?: () => void
}) {
  const [chosen, setChosen] = useState(0)
  const [query, setQuery] = useState('')
  const [family, setFamily] = useState('')
  const owners = new Map<number, string[]>()
  for (const point of [overview.local, ...overview.agents]) {
    if (!point.included) continue
    const asns = point === overview.local && overview.homeAsns.length ? overview.homeAsns : [point.detectedAsn]
    for (const n of asns) if (n) owners.set(n, [...(owners.get(n) ?? []), point.name])
  }
  const asns = [...new Set([...owners.keys(), ...overview.prefixes.flatMap(p => p.status.origins)])]
  const asn = asns.includes(chosen) ? chosen : asns[0]
  const profile = useInsight('network', { asn: String(asn) }, !!asn)
  const pdb = profile?.peering
  const announced = profile?.announced
  const v6 = announced?.prefixes.filter(p => p.includes(':')).length ?? 0
  const filtered = announced?.prefixes.filter(p => (!family || p.includes(':') === (family === '6')) && p.toLowerCase().includes(query.toLowerCase())) ?? []
  return <>
    <section className={PANEL}>
      <div className={HEAD}>
        <h2 className="text-sm font-medium">Probe networks &amp; watched origins</h2>
        {onManage && <Button size="sm" variant="secondary" onClick={onManage}>Manage probes</Button>}
      </div>
      <div className="mt-4 grid max-h-52 gap-2 overflow-y-auto @2xl/main:grid-cols-2 @5xl/main:grid-cols-3">
        {asns.map(n => <button type="button" key={n} aria-pressed={n === asn} onClick={() => { setChosen(n); setQuery(''); setFamily('') }}
          className="min-w-0 cursor-pointer rounded-2xl border border-border p-3 text-left hover:bg-muted aria-pressed:border-primary aria-pressed:bg-primary/10">
          <p className="truncate text-sm font-medium">{asLabel(n, overview.asNames)}</p>
          <p className={NOTE}>{owners.get(n)?.join(' · ') ?? 'Watched origin'}</p>
        </button>)}
      </div>
      {!asn && <p className={NOTE}>Waiting for a probe ASN or a watched route.</p>}
    </section>
    {asn && (!profile ? <div className={PANEL}><Pending failed={profile === null} /></div> : <>
      <div className="grid gap-4 @5xl/main:grid-cols-2">
        <section className={PANEL}>
          <h2 className="text-sm font-medium">AS{asn} · Announced prefixes</h2>
          {announced ? <>
            <p className={NOTE}>RIPE RIS · {announced.from.slice(0, 10)} to {announced.to.slice(0, 10)}</p>
            <div className="my-4 flex flex-wrap gap-2">
              <select className={FIELD} aria-label="Address family" value={family} onChange={e => setFamily(e.target.value)}>
                <option value="">All ({announced.prefixes.length})</option>
                <option value="4">IPv4 ({announced.prefixes.length - v6})</option><option value="6">IPv6 ({v6})</option>
              </select>
              <input className={FIELD + ' min-w-0 flex-1'} aria-label="Find an announced prefix" placeholder="Find a prefix" type="search" value={query} onChange={e => setQuery(e.target.value)} />
            </div>
            <div className="max-h-52 divide-y divide-border overflow-y-auto">
              {filtered.slice(0, 200).map(prefix => {
                const watched = overview.prefixes.find(p => p.prefix === prefix)
                return <div key={prefix} className={HEAD + ' py-2 font-mono text-xs'}>
                  {prefix}
                  {watched && <button type="button" className="cursor-pointer text-primary" onClick={() => onOpen(watched.id)}>Watched →</button>}
                </div>
              })}
              {!filtered.length && <p className={NOTE}>No matching announcements.</p>}
            </div>
            {filtered.length > 200 && <p className={NOTE}>Showing 200 of {filtered.length}. Narrow the search to see more.</p>}
          </> : <p className={NOTE}>Announcement data unavailable.</p>}
          <h3 className="mt-5 text-sm font-medium">Upstream neighbours</h3>
          <p className={NOTE}>Adjacent ASNs in RIS paths. Commercial relationships are unknown.</p>
          <div className="mt-2 flex max-h-32 flex-wrap gap-2 overflow-y-auto">
            {profile.neighbours?.map(n => <a key={n} className="rounded-lg bg-muted px-2 py-1 font-mono text-xs hover:text-primary" href={'https://stat.ripe.net/AS' + n} target="_blank" rel="noreferrer">AS{n}</a>)}
            {!profile.neighbours?.length && <span className={NOTE}>{profile.neighbours ? 'No neighbours reported.' : 'Neighbour data unavailable.'}</span>}
          </div>
        </section>
        <section className={PANEL}>
          <h2 className="text-sm font-medium">PeeringDB · {pdb?.name ?? 'AS' + asn}</h2>
          {!pdb ? <p className={NOTE}>No profile returned. PeeringDB may be unavailable or rate limited.</p> : <>
            <p className={NOTE}>{pdb.type || 'Network'} · {pdb.policy || 'Unspecified'} peering policy · <a className="text-primary" href={'https://www.peeringdb.com/net/' + pdb.id} target="_blank" rel="noreferrer">Profile ↗</a></p>
            <h3 className="mb-2 mt-4 text-sm font-medium">Exchange connections · {pdb.exchanges.length}</h3>
            <div className="max-h-44 divide-y divide-border overflow-y-auto">{pdb.exchanges.map((ix, i) =>
              <a key={i} className={HEAD + ' py-2 text-xs hover:text-primary'} href={'https://www.peeringdb.com/ix/' + ix.id} target="_blank" rel="noreferrer">
                {ix.name}<span className="text-muted-foreground">{ix.speed ? ix.speed / 1000 + ' Gbps' : '—'}</span>
              </a>)}</div>
            <h3 className="mb-2 mt-5 text-sm font-medium">Facilities · {pdb.facilities.length}</h3>
            <div className="max-h-44 divide-y divide-border overflow-y-auto">{pdb.facilities.map(f =>
              <a key={f.id} className={HEAD + ' py-2 text-xs hover:text-primary'} href={'https://www.peeringdb.com/fac/' + f.id} target="_blank" rel="noreferrer">
                {f.name}<span className="text-muted-foreground">{f.city}, {f.country}</span>
              </a>)}</div>
          </>}
        </section>
      </div>
      <EventFeed compact asn={asn} onOpen={onOpen} />
    </>)}
    <section className={PANEL}>
      <h2 className="text-sm font-medium">Origin authorisation</h2>
      <p className={NOTE}>RIPEstat checks each watched prefix and current origin. No ROA means no covering authorisation was found.</p>
      {!checks ? <Pending failed={checks === null} /> : overview.prefixes.map(p => <div key={p.id} className={HEAD + ' mt-3 border-t border-border pt-3'}>
        <button className="cursor-pointer font-mono text-sm hover:text-primary" onClick={() => onOpen(p.id)}>{p.prefix}</button>
        {p.status.origins.length === 0 && <span className={NOTE}>No current origin</span>}
        {p.status.origins.map(n => <span key={n} className="inline-flex items-center gap-2 text-sm">AS{n}<OriginBadges checks={checks} asn={n} prefix={p.prefix} /></span>)}
      </div>)}
    </section>
  </>
}
