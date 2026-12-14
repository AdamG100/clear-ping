import type { BgpStatus } from '@/types/bgp'
import { getDatabase } from '../db/database'
import { all, run } from './store'

export const INTERVAL = 300_000

export async function recordSnapshot(id: string, status: BgpStatus, now = Date.now()) {
  const shares = Object.fromEntries(status.upstreams.map(up => [up.asn, up.peers]))
  await run(await getDatabase(), `INSERT INTO bgp_history(prefix_id, bucket, seen, total, upstreams)
    VALUES (?, ?, ?, ?, ?) ON CONFLICT(prefix_id, bucket) DO UPDATE SET
    seen = excluded.seen, total = excluded.total, upstreams = excluded.upstreams`,
  [id, Math.floor(now / INTERVAL) * INTERVAL, status.visibility.seen, status.visibility.total, JSON.stringify(shares)])
}

interface Snapshot {
  bucket: number
  seen: number | null
  total: number | null
  upstreams: string | null
  withdrawals: number
}

export function aggregate(rows: Snapshot[], step: number) {
  const bins = new Map<number, { at: number; seen: number; total: number; samples: number; withdrawals: number; carriers: Record<number, number> }>()
  for (const row of rows) {
    const at = Math.floor(row.bucket / step) * step
    const bin = bins.get(at) ?? { at, seen: 0, total: 0, samples: 0, withdrawals: 0, carriers: {} as Record<number, number> }
    bin.withdrawals += row.withdrawals
    if (row.total !== null && row.seen !== null) {
      bin.samples++
      bin.total += row.total
      bin.seen += row.seen
      const shares: Record<number, number> = JSON.parse(row.upstreams ?? '{}')
      for (const [asn, count] of Object.entries(shares)) bin.carriers[+asn] = (bin.carriers[+asn] ?? 0) + count
    }
    bins.set(at, bin)
  }
  return [...bins.values()]
}

export async function history(id: string, days: number) {
  const step = days === 1 ? INTERVAL : days === 7 ? 3600_000 : 4 * 3600_000
  const end = Date.now()
  const start = end - days * 86400_000
  const rows = await all<Snapshot>(await getDatabase(),
    'SELECT bucket, seen, total, upstreams, withdrawals FROM bgp_history WHERE prefix_id = ? AND bucket >= ? ORDER BY bucket', [id, start])
  return { start, end, step, bins: aggregate(rows, step) }
}
