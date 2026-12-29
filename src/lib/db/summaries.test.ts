import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { cleanOldMeasurements, createTarget, finestBucket, getBucketedMeasurements, getMeasurements, getTargetById, getTargetStatistics, setTargetProbes, storeMeasurements } from './database'
import { closeDatabase, initDatabase } from './open'
import type { Database } from './connection'
import { mergeMonitors } from '../targets/merge'
import type { ProbeMeasurement } from '@/types/probe'

const HOUR = 3_600_000
const DAY = 24 * HOUR
const now = Date.now()
const from = Math.floor((now - 100 * DAY) / HOUR) * HOUR

/** Forty days of readings, one every ten minutes, ending sixty days ago. Some lose a little, and a few get no answer. */
function history(targetId: string, over: Partial<ProbeMeasurement> = {}): ProbeMeasurement[] {
  return Array.from({ length: 40 * 144 }, (_, i) => {
    const success = i % 97 !== 0
    const latency = 20 + 10 * Math.sin(i / 50) + (i % 7)
    return {
      targetId,
      timestamp: new Date(from + i * 600_000),
      success,
      latency: success ? latency : null,
      latencyMin: success ? latency - 2 : null,
      latencyMax: success ? latency + 5 : null,
      latencyP50: success ? latency : null,
      packetLoss: success ? (i % 41 === 0 ? 20 : 0) : 100,
      jitter: success ? 1 + (i % 5) : null,
      ...over,
    } as ProbeMeasurement
  })
}

const target = (id: string) => createTarget({ id, name: id, host: '192.0.2.1', probeType: 'ping', interval: 600, status: 'active' })
const all = [new Date(from), new Date(now)] as const

let db: Database
beforeAll(async () => {
  db = await initDatabase()
})
afterAll(closeDatabase)

const hours = async (id: string) => (await db.get<{ n: number }>('SELECT COUNT(*) AS n FROM hourly_readings WHERE target_id = ?', [id]))!.n

describe('hourly summaries', () => {
  it('say the same as the readings they stand for', async () => {
    await target('kept')
    await storeMeasurements(history('kept'))
    const width = 6 * HOUR
    const before = { figures: (await getTargetStatistics('kept', ...all))!, chart: await getBucketedMeasurements('kept', ...all, width) }

    // Half-way through it: what is older is summarised, and what is newer is still there in full.
    const removed = await cleanOldMeasurements(80, null)
    expect(removed).toBeGreaterThan(19 * 144)
    expect(await hours('kept')).toBe(removed / 6)
    expect(await cleanOldMeasurements(80, null)).toBe(0)

    const after = { figures: (await getTargetStatistics('kept', ...all))!, chart: await getBucketedMeasurements('kept', ...all, width) }
    const { medianLatency, latencyP10, latencyP90, medianJitter, jitterP10, jitterP90, lastProbe, lossBands, ...exact } = after.figures
    for (const [name, value] of Object.entries(exact)) {
      const was = before.figures[name as keyof typeof exact]
      if (typeof value === 'number') expect(value, name).toBeCloseTo(was as number, 4)
      else expect(value, name).toEqual(was)
    }
    expect(lossBands).toEqual(before.figures.lossBands)
    expect(lastProbe).toEqual(before.figures.lastProbe)
    // Taken from each hour rather than from every reading, so near and no more. They still
    // cover how much the hours differ from each other, which here is most of it.
    const near = (value: number | null, was: number | null, by: number) => expect(Math.abs(value! - was!)).toBeLessThan(by)
    near(medianLatency, before.figures.medianLatency, 1)
    near(latencyP10, before.figures.latencyP10, 1)
    near(latencyP90, before.figures.latencyP90, 1)
    near(medianJitter, before.figures.medianJitter, 0.5)
    near(jitterP10, before.figures.jitterP10, 0.6)
    near(jitterP90, before.figures.jitterP90, 0.6)

    expect(after.chart).toHaveLength(before.chart.length)
    after.chart.forEach((bucket, at) => {
      const was = before.chart[at]
      expect(bucket).toMatchObject({ timestamp: was.timestamp, sampleCount: was.sampleCount, isOnline: was.isOnline })
      for (const part of ['latency', 'minLatency', 'maxLatency', 'p50Latency', 'packetLoss', 'maxPacketLoss', 'jitter'] as const) {
        expect(bucket[part]!, part).toBeCloseTo(was[part]!, 3)
      }
    })
  })

  it('are drawn no finer than the hour, and leave recent periods as they were', async () => {
    const day = (ago: number) => [new Date(now - ago * DAY), new Date(now - (ago - 1) * DAY)] as const
    expect(await finestBucket(['kept'], ...day(95), 216_000)).toBe(HOUR)
    expect(await finestBucket(['kept'], ...day(70), 216_000)).toBe(216_000)
    expect(await finestBucket(['kept'], ...all, 6 * HOUR)).toBe(6 * HOUR)
    expect(await finestBucket([], ...day(95), 216_000)).toBe(216_000)
  })

  it('keep each probe and address family apart', async () => {
    await target('split')
    const only = (over: Partial<ProbeMeasurement>) => history('split', over).slice(0, 12)
    await storeMeasurements([...only({ probe: 'local', family: 4 }), ...only({ probe: 'local', family: 6 }), ...only({ probe: 'far', family: 4 })])
    await cleanOldMeasurements(80, null)
    expect(await hours('split')).toBe(6)
    expect((await getTargetStatistics('split', ...all))!.sampleCount).toBe(36)
    expect((await getTargetStatistics('split', ...all, { probe: 'far' }))!.sampleCount).toBe(12)
    expect((await getTargetStatistics('split', ...all, { probe: 'local', family: 6 }))!.sampleCount).toBe(12)
  })

  it('go when they are past their own time', async () => {
    await target('brief')
    await storeMeasurements(history('brief'))
    await cleanOldMeasurements(80, 90)
    const oldest = await db.get<{ hour: number }>('SELECT MIN(hour) AS hour FROM hourly_readings')
    expect(oldest!.hour).toBeGreaterThan(now - 90 * DAY - HOUR)
    expect((await getMeasurements('brief', ...all)).at(0)!.timestamp.getTime()).toBeGreaterThan(now - 81 * DAY)
  })

  it('are not made unless asked for', async () => {
    await target('off')
    await storeMeasurements(history('off'))
    expect(await cleanOldMeasurements(80)).toBeGreaterThan(0)
    expect(await hours('off')).toBe(0)
  })

  it('summarise each reading once when two do it at the same moment', async () => {
    await target('twice')
    const readings = history('twice').slice(0, 1200)
    await storeMeasurements(readings)
    const removed = await Promise.all([cleanOldMeasurements(80, null), cleanOldMeasurements(80, null)])
    expect(removed[0] + removed[1]).toBe(1200)
    expect((await getTargetStatistics('twice', ...all))!.sampleCount).toBe(1200)
  })

  it('go with the monitor when it is merged into another', async () => {
    await target('into')
    expect((await getTargetStatistics('into', ...all))).toBeNull()
    await mergeMonitors('into', ['twice'])
    expect(await getTargetById('twice')).toBeNull()
    expect((await getTargetStatistics('into', ...all))!.sampleCount).toBe(1200)
  })

  it('keep a probe that was taken off listed while there are some from it', async () => {
    const far = 'far-away'
    await db.run("INSERT INTO probe_agents (id, name, address, port, token, created_at, updated_at) VALUES (?, 'Far', '192.0.2.50', 8443, 't', 0, 0)", [far])
    await target('moved')
    await setTargetProbes('moved', [far, 'local'])
    await storeMeasurements(history('moved', { probe: far }).slice(0, 12))
    await setTargetProbes('moved', ['local'])
    const listed = async () => (await db.all<{ probe: string }>('SELECT probe FROM target_probes WHERE target_id = ? ORDER BY probe', ['moved'])).map(row => row.probe)
    await cleanOldMeasurements(80, null)
    expect(await listed()).toEqual([far, 'local'].sort())
    await cleanOldMeasurements(80, 90)
    expect(await listed()).toEqual(['local'])
  })
})
