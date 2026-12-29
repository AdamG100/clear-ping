import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import type { ProbeType } from '@/types/probe'

const dbFile = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'clearping-latest-kinds-')), 'test.db')
process.env.CLEARPING_DB_PATH = dbFile

const { initDatabase, closeDatabase } = await import('./open')
const { createTarget, storeMeasurement, getLatestMeasurementForAllTargets } = await import('./database')

const KINDS: Array<{ id: string; probeType: ProbeType; host: string }> = [
  { id: 'cron', probeType: 'heartbeat', host: 'cron-example' },
  { id: 'cert', probeType: 'ssl', host: 'example.com' },
  { id: 'domain', probeType: 'domainExpiry', host: 'example.com' },
]

beforeAll(async () => {
  await initDatabase()
  for (const kind of KINDS) {
    await createTarget({ id: kind.id, name: kind.id, host: kind.host, probeType: kind.probeType, interval: 3600, status: 'active' })
  }
})

afterAll(async () => {
  await closeDatabase()
  fs.rmSync(path.dirname(dbFile), { recursive: true, force: true })
})

describe('the latest reading of a monitor that is not timed', () => {
  it('is attached for a cron job, an SSL certificate and a domain, whatever the latency', async () => {
    for (const [index, kind] of KINDS.entries()) {
      await storeMeasurement({
        targetId: kind.id,
        timestamp: new Date(Date.parse('2026-08-19T12:00:00.000Z') + index * 1000),
        latency: null,
        packetLoss: 0,
        jitter: null,
        success: true,
        details: { heartbeat: { event: 'ping' } },
      })
    }
    const latest = await getLatestMeasurementForAllTargets()
    for (const kind of KINDS) {
      expect(latest[kind.id], kind.probeType).toBeDefined()
      expect(latest[kind.id].success).toBe(true)
      expect(latest[kind.id].latency).toBeNull()
    }
  })
})
