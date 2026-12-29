import { describe, expect, it, vi } from 'vitest'
import { assess } from './assess'
import type { BgpOverview } from '@/types/bgp'

vi.mock('../db/open', () => ({ getDatabase: vi.fn() }))
vi.mock('../db/database', () => ({ getAllTargets: vi.fn() }))
vi.mock('./exchanges', () => ({ askPeeringDb: vi.fn() }))
vi.mock('./ripestat', () => ({ ask: vi.fn() }))
vi.mock('./store', () => ({
  EVENTS_KEPT_MS: 1209600000, UPDATES_KEPT_MS: 172800000,
  listBgpEvents: async () => [],
  listBgpUpdates: async () => [
    { id: 1, at: 1, collector: 'rrc19', kind: 'announce', path: [1, 2, 3], previousPath: null },
    { id: 2, at: 2, collector: 'rrc19', kind: 'announce', path: [1, 4, 3], previousPath: [1, 2, 3] },
    { id: 3, at: 3, collector: 'rrc19', kind: 'announce', path: [1, 4, 5], previousPath: [1, 4, 3] },
    { id: 4, at: 4, collector: 'rrc19', kind: 'withdraw', path: null, previousPath: [1, 4, 5] },
  ],
}))

const { insights, feed, validation } = await import('./insights')
const { ask } = await import('./ripestat')

const prefix = { id: 'a', prefix: '203.0.113.0/24', address: null, baseline: null, label: null, createdAt: 0 }
const overview: BgpOverview = {
  enabled: true,
  connection: { state: 'live', since: 0, lastMessageAt: null, error: null },
  asNames: {},
  prefixes: [{ ...prefix, status: { ...assess(prefix, []), origins: [64500] } }],
  local: { id: 'server', name: 'Local', network: null, included: true, detectedAsn: 64501 },
  homeAsns: [],
  agents: [{ id: 'west', name: 'West', network: null, included: false, detectedAsn: 64502 }],
}

describe('routing analytics', () => {
  it('separates upstream changes from origin changes and orders messages newest first', async () => {
    expect((await feed(overview, 'a')).map(e => e.kind)).toEqual(['Withdrawal', 'Origin change', 'Upstream change', 'Announcement'])
    expect(await feed(overview, 'other')).toEqual([])
  })
  it('refuses unassociated network lookups, disabled views and unsupported ranges', async () => {
    for (const query of ['view=network&asn=64502', 'view=network&asn=64503', 'view=history&id=a&days=100']) {
      expect(await insights(new URLSearchParams(query), overview)).toBeNull()
    }
    expect(await insights(new URLSearchParams('view=events'), { ...overview, enabled: false })).toBeNull()
    expect(ask).not.toHaveBeenCalled()
  })
  it('validates the effective route and distinguishes missing ROAs from lookup failure', async () => {
    vi.mocked(ask).mockResolvedValueOnce({ status: 'unknown' }).mockRejectedValueOnce(new Error())
    const pair = { prefix: '203.0.113.0/25', watched: '203.0.113.0/24', asn: 64500 }
    const rows = await validation([pair, { ...pair, asn: 64501 }])
    expect(rows.map(r => r.status)).toEqual(['unknown', 'unavailable'])
    expect(vi.mocked(ask).mock.calls[0][3]?.get('prefix')).toBe(pair.prefix)
  })
})
