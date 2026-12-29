import type { BgpOverview } from '@/types/bgp'
import { getAllTargets } from '../db/database'
import { getDatabase } from '../db/open'
import { askPeeringDb } from './exchanges'
import { addressIn, isAddress } from './prefix'
import { ask } from './ripestat'
import { listBgpEvents, listBgpUpdates, EVENTS_KEPT_MS, UPDATES_KEPT_MS } from './store'
import { history } from './history'
import { upstreamOf } from './path'

// Share pending lookups across dashboard refreshes. Failed providers retry sooner.
const cache = new Map<string, { until: number; value: Promise<unknown> }>()
function cached<T>(key: string, load: () => Promise<T>): Promise<T | null> {
  const hit = cache.get(key)
  if (hit && hit.until > Date.now()) return hit.value as Promise<T | null>
  if (cache.size >= 256) cache.delete(cache.keys().next().value!)
  const entry = { until: Date.now() + 900_000, value: load().catch(() => {
    entry.until = Date.now() + 60_000
    return null
  }) }
  cache.set(key, entry)
  return entry.value
}

interface PeeringNetwork {
  id: number
  name: string
  info_type: string
  policy_general: string
  netixlan_set: { ix_id: number; name: string; speed: number; operational: boolean }[]
  netfac_set: { fac_id: number; name: string; city: string; country: string }[]
}

export async function network(asn: number) {
  const [announced, neighbours, peering] = await Promise.all([
    cached('announced' + asn, async () => {
      const data = await ask<{ prefixes: { prefix: string }[]; query_starttime: string; query_endtime: string }>('announced-prefixes', 'AS' + asn, 12000)
      return { prefixes: data.prefixes.map(p => p.prefix), from: data.query_starttime, to: data.query_endtime }
    }),
    cached('neighbours' + asn, async () => {
      const data = await ask<{ neighbours: { asn: number; type: string; power: number }[] }>('asn-neighbours', 'AS' + asn, 12000)
      return data.neighbours.filter(n => n.type === 'left').sort((a, b) => b.power - a.power).map(n => n.asn)
    }),
    cached('peering' + asn, async () => {
      const [p] = await askPeeringDb<PeeringNetwork>('net?asn=' + asn + '&depth=2')
      if (!p) return null
      return {
        id: p.id, name: p.name, type: p.info_type, policy: p.policy_general,
        exchanges: (p.netixlan_set ?? []).filter(row => row.operational).map(({ ix_id, name, speed }) => ({ id: ix_id, name, speed })),
        facilities: (p.netfac_set ?? []).map(({ fac_id, name, city, country }) => ({ id: fac_id, name, city, country })),
      }
    }),
  ])
  return { asn, announced, neighbours, peering }
}

export async function validation(checks: { watched: string; prefix: string; asn: number }[]) {
  const results = []
  for (let i = 0; i < checks.length; i += 4) {
    results.push(...await Promise.all(checks.slice(i, i + 4).map(async ({ watched, prefix, asn }) => {
      const result = await cached('rpki' + asn + '/' + prefix, () =>
        ask<{ status: string }>('rpki-validation', String(asn), 8000, new URLSearchParams({ prefix })))
      return { watched, prefix, asn, status: result?.status ?? 'unavailable' }
    })))
  }
  return results
}

export async function feed(overview: BgpOverview, id: string) {
  const now = Date.now()
  const groups = await Promise.all(overview.prefixes.filter(p => !id || p.id === id).map(async p => {
    const [events, updates] = await Promise.all([listBgpEvents(p.id, now - EVENTS_KEPT_MS), listBgpUpdates(p.id, now - UPDATES_KEPT_MS, 500)])
    const base = { prefixId: p.id, prefix: p.prefix, label: p.label }
    return [
      ...events.map(e => ({ ...base, key: 'e' + e.id, at: e.at,
        kind: e.kind === 'home' ? 'Probe route' : e.kind === 'learned' ? 'Baseline' : e.state === 'hijack' ? 'Unexpected origin' : e.state === 'normal' ? 'Normal' : e.state === 'diverted' ? 'Diversion' : e.state === 'learning' ? 'Learning' : 'Withdrawal',
        message: e.reasons.join(' · ') || e.state, path: '', previous: '', peer: '', pathLength: 0, previousLength: 0 })),
      ...updates.map(u => {
        const previous = u.previousPath
        const changed = !!previous?.length && !!u.path?.length
        const kind = u.kind === 'withdraw' ? 'Withdrawal' : changed && previous.at(-1) !== u.path?.at(-1) ? 'Origin change'
          : changed && upstreamOf(previous) !== upstreamOf(u.path ?? []) ? 'Upstream change' : 'Announcement'
        return { ...base, key: 'u' + u.id, at: u.at, kind, message: u.collector.toUpperCase() + ' · ' + u.prefix,
          path: u.path?.join(' → ') ?? '', previous: previous?.join(' → ') ?? '', peer: u.peer, pathLength: u.path?.length ?? 0, previousLength: previous?.length ?? 0 }
      }),
    ]
  }))
  return groups.flat().sort((a, b) => b.at - a.at)
}

interface Reading {
  id: string
  probe: string
  period: number
  latency: number | null
  loss: number | null
  count: number
}

export async function performance(prefix: string, overview: BgpOverview, at: number) {
  const monitors = (await getAllTargets()).filter(t => addressIn(isAddress(t.host) ? t.host : t.resolvedAddress ?? '', prefix))
  const probes = [overview.local, ...overview.agents.filter(a => a.included)]
  const ids = monitors.map(m => m.id)
  const keys = probes.map(p => p.id === 'server' ? 'local' : p.id)
  const window = 15 * 60_000
  const rows = ids.length ? await (await getDatabase()).all<Reading>(`
    SELECT target_id AS id, probe, (timestamp >= ?)::int AS period,
      AVG(CASE WHEN success = 1 THEN latency END) AS latency, AVG(packet_loss) AS loss, COUNT(*) AS count
    FROM measurements WHERE target_id IN (${ids.map(() => '?')}) AND probe IN (${keys.map(() => '?')})
      AND timestamp >= ? AND timestamp < ? GROUP BY target_id, probe, period`,
  [at, ...ids, ...keys, at - window, at + window]) : []
  return { at, monitors: monitors.map(m => ({ id: m.id, name: m.name, address: isAddress(m.host) ? m.host : m.resolvedAddress })), probes: probes.map((p,i) => ({ id: keys[i], name: p.name })), rows }
}

export async function insights(params: URLSearchParams, overview: BgpOverview) {
  if (!overview.enabled) return null
  const view = params.get('view')
  const id = params.get('id') ?? ''
  if (view === 'events') return feed(overview, id)
  if (view === 'network') {
    const asn = Number(params.get('asn'))
    const known = [...overview.homeAsns, overview.local.detectedAsn, ...overview.agents.filter(a => a.included).map(a => a.detectedAsn),
      ...overview.prefixes.flatMap(p => p.status.origins)]
    if (asn > 0 && known.includes(asn)) return network(asn)
  }
  const prefix = overview.prefixes.find(p => p.id === id)
  if (!prefix) return null
  const days = Number(params.get('days'))
  if (view === 'history' && [1, 7, 30].includes(days)) return history(id, days)
  if (view === 'performance') {
    const now = Date.now()
    const at = params.has('at') ? Number(params.get('at')) : now
    if (Number.isSafeInteger(at) && at <= now && at >= now - EVENTS_KEPT_MS) return performance(prefix.prefix, overview, at)
  }
  return null
}
