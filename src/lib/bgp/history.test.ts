import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import type { BgpStatus } from '@/types/bgp'

const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'clearping-history-'))
process.env.CLEARPING_DB_PATH = path.join(folder, 'history.db')
const { initDatabase, closeDatabase } = await import('../db/open')
const { addBgpPrefix, recordBgpUpdates, deleteBgpPrefix, pruneBgp } = await import('./store')
const { aggregate, history, recordSnapshot, INTERVAL } = await import('./history')

beforeAll(async () => { await initDatabase() })
afterAll(async () => {
  await closeDatabase()
  fs.rmSync(folder, { recursive: true, force: true })
})

describe('routing history', () => {
  it('keeps withdrawals when a sample is refreshed, expires old data and removes unwatched history', async () => {
    const prefix = await addBgpPrefix({ prefix: '2001:db8::/32', address: null, label: null, baseline: null })
    const at = Date.now() - INTERVAL
    const update = { prefixId: prefix.id, at, collector: 'rrc01', peer: '::1', prefix: prefix.prefix, kind: 'withdraw' as const, path: null, previousPath: [64500] }
    const status = { visibility: { seen: 8, total: 10 }, upstreams: [{ asn: 64501, peers: 8, expected: true }] } as BgpStatus
    await recordBgpUpdates([update, update, { ...update, kind: 'announce', path: [64500] }])
    await recordSnapshot(prefix.id, status, at)
    await recordSnapshot(prefix.id, status, at)
    const { bins } = await history(prefix.id, 1)
    expect(bins).toHaveLength(1)
    expect(bins[0]).toMatchObject({ withdrawals: 2, samples: 1, seen: 8, total: 10, carriers: { 64501: 8 } })
    await pruneBgp(at + 31 * 86400_000)
    expect((await history(prefix.id, 30)).bins).toHaveLength(0)
    await recordSnapshot(prefix.id, status, at)
    await deleteBgpPrefix(prefix.id)
    expect((await history(prefix.id, 1)).bins).toHaveLength(0)
  })

  it('weights visibility by peer observations and never fills gaps with zero visibility', () => {
    const a = { bucket: 0, seen: 1, total: 1, withdrawals: 1, upstreams: '{"1":1}' }
    const bins = aggregate([a, { ...a, bucket: INTERVAL, seen: 2, total: 9, upstreams: '{"1":1,"2":1}' },
      { bucket: 3600000, seen: null, total: null, upstreams: null, withdrawals: 3 }], 3600000)
    expect(bins[0]).toMatchObject({ seen: 3, total: 10, samples: 2, carriers: { 1: 2, 2: 1 } })
    expect(bins[1]).toMatchObject({ samples: 0, withdrawals: 3, total: 0 })
  })
})
