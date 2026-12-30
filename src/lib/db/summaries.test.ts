import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import {
  cleanOldMeasurements, createTarget, finestBucket, getBucketedMeasurements, getLineBuckets, getLineStatistics, getMeasurements, getTargetById,
  getTargetStatistics, setTargetProbes, storeMeasurements,
} from './database'
import { closeDatabase, initDatabase } from './open'
import type { Database } from './connection'
import { partsOf } from './history'
import { percentilesOf, stepFor, summariseDays, summariseNextDay, type Steps } from './summaries'
import { mergeMonitors } from '../targets/merge'
import type { ProbeMeasurement } from '@/types/probe'

const HOUR = 3_600_000
const DAY = 24 * HOUR
const now = Date.now()
const today = Math.floor(now / DAY) * DAY
const from = Math.floor((now - 100 * DAY) / HOUR) * HOUR

/** Readings every ten minutes, forty days of them unless said. Some lose a little, and a few get no answer. */
function history(targetId: string, over: Partial<ProbeMeasurement> = {}, start = from, count = 40 * 144): ProbeMeasurement[] {
  return Array.from({ length: count }, (_, i) => {
    const success = i % 97 !== 0
    const latency = 20 + 10 * Math.sin(i / 50) + (i % 7)
    return {
      targetId,
      timestamp: new Date(start + i * 600_000),
      success,
      latency: success ? latency : null,
      minLatency: success ? latency - 2 : null,
      maxLatency: success ? latency + 5 : null,
      p50Latency: success ? latency : null,
      packetLoss: success ? (i % 41 === 0 ? 20 : 0) : 100,
      jitter: success ? 1 + (i % 5) : null,
      ...over,
    } as ProbeMeasurement
  })
}

const target = (id: string) => createTarget({ id, name: id, host: '192.0.2.1', probeType: 'ping', interval: 600, status: 'active' })
const all = [new Date(from), new Date(now)] as const
const far = 'far-away'

let db: Database
const count = async (table: string, id: string) => (await db.get<{ n: number }>(`SELECT COUNT(*) AS n FROM ${table} WHERE target_id = ?`, [id]))!.n
const both = async (id: string, scope = {}) => ({
  figures: (await getTargetStatistics(id, ...all, scope))!,
  hours: await getBucketedMeasurements(id, ...all, 6 * HOUR, scope),
  days: await getBucketedMeasurements(id, ...all, 2 * DAY, scope),
})
type Both = Awaited<ReturnType<typeof both>>

/** Everything but the median and what is around it is exact, and those are to within one in a hundred, three for jitter. */
function expectSame(after: Both, before: Both) {
  for (const [name, was] of Object.entries(before.figures)) {
    const value = after.figures[name as keyof Both['figures']]
    if (/median|P10|P90/.test(name)) expect(Math.abs((value as number) / (was as number) - 1), name).toBeLessThan(/jitter/i.test(name) ? 0.03 : 0.01)
    else if (typeof was === 'number') expect(value, name).toBeCloseTo(was, 4)
    else expect(value, name).toEqual(was)
  }
  for (const chart of ['hours', 'days'] as const) {
    expect(after[chart]).toHaveLength(before[chart].length)
    after[chart].forEach((bucket, at) => {
      const was = before[chart][at]
      expect(bucket).toMatchObject({ timestamp: was.timestamp, sampleCount: was.sampleCount, isOnline: was.isOnline })
      for (const part of ['latency', 'minLatency', 'maxLatency', 'p50Latency', 'packetLoss', 'maxPacketLoss', 'jitter'] as const) {
        expect(bucket[part]!, part).toBeCloseTo(was[part]!, 2)
      }
    })
  }
}

let before: Both
beforeAll(async () => {
  db = await initDatabase()
  await db.run("INSERT INTO probe_agents (id, name, address, port, token, created_at, updated_at) VALUES (?, 'Far', '192.0.2.50', 8443, 't', 0, 0)", [far])
  for (const id of ['kept', 'recent', 'split', 'brief', 'other', 'into', 'moved']) await target(id)
  await setTargetProbes('split', ['local', far])
  await setTargetProbes('moved', [far, 'local'])
  const twelve = (over: Partial<ProbeMeasurement>) => history('split', over, from, 12)
  await storeMeasurements([
    ...history('kept'),
    // Up to a minute ago, so that part of it is today's.
    ...history('recent', {}, now - 60_000 - 19 * DAY, 19 * 144 + 1),
    ...twelve({ probe: 'local', family: 4 }), ...twelve({ probe: 'local', family: 6 }), ...twelve({ probe: far, family: 4 }),
    ...history('brief'),
    ...history('other', {}, from, 1200),
    ...history('moved', { probe: far }, from, 12),
  ])
  await setTargetProbes('moved', ['local'])
  before = await both('kept')
})
afterAll(closeDatabase)

describe('summaries', () => {
  it('say the same as the readings they stand for, whether those are still there or not', async () => {
    const recent = await both('recent')
    // Two at the same moment, as a separate prober and Maintenance can be: each day is done once.
    await Promise.all([summariseDays(db), summariseDays(db)])
    expect(await count('hourly_readings', 'kept')).toBe(40 * 24)
    expect(await count('measurements', 'kept')).toBe(40 * 144)
    expectSame(await both('kept'), before)
    expectSame(await both('recent'), recent)
    // Nothing of today is summarised, so nothing of it can be behind.
    expect((await db.get<{ day: number }>('SELECT MAX(day) AS day FROM daily_readings'))!.day).toBeLessThan(today)

    const removed = await cleanOldMeasurements(80, null)
    expect(removed).toBeGreaterThan(19 * 144)
    expect(await cleanOldMeasurements(80, null)).toBe(0)
    expect(await count('measurements', 'kept')).toBeLessThan(21 * 144)
    expectSame(await both('kept'), before)
  })

  it('show a reading the moment it is stored', async () => {
    const was = (await getTargetStatistics('recent', ...all))!
    await storeMeasurements(history('recent', { latency: 900, maxLatency: 900, success: true }, now - 1000, 1))
    const end = [all[0], new Date(now + DAY)] as const
    const is = (await getTargetStatistics('recent', ...end))!
    expect(is.sampleCount).toBe(was.sampleCount + 1)
    expect(is.maxLatency).toBe(900)
    expect((await getBucketedMeasurements('recent', ...end, DAY)).at(-1)!.maxLatency).toBe(900)
  })

  it('are drawn in whole hours or days, and leave short periods as they were', async () => {
    const day = (ago: number) => [new Date(now - ago * DAY), new Date(now - (ago - 1) * DAY)] as const
    expect(await finestBucket(['kept'], ...day(95), 216_000)).toBe(HOUR)
    expect(await finestBucket(['kept'], ...day(70), 216_000)).toBe(216_000)
    expect(await finestBucket(['kept'], ...all, 5.4 * HOUR)).toBe(5 * HOUR)
    expect(await finestBucket(['kept'], ...all, 21.9 * HOUR)).toBe(DAY)
    expect(await finestBucket(['kept'], ...all, 4.6 * DAY)).toBe(5 * DAY)
    expect(await finestBucket([], ...day(95), 216_000)).toBe(216_000)
  })

  it('keep each probe and address family apart, and read several lines at once in their order', async () => {
    const lines = [{ targetId: 'split' }, { targetId: 'split', probe: far }, { targetId: 'nobody' }, { targetId: 'split', probe: 'local', family: 6 as const }]
    expect((await getLineStatistics(lines, ...all)).map(each => each?.sampleCount)).toEqual([36, 12, undefined, 12])
    expect((await getLineBuckets(lines, ...all, DAY)).map(each => each.reduce((sum, bucket) => sum + bucket.sampleCount, 0))).toEqual([36, 12, 0, 12])
    expect(await count('hourly_readings', 'split')).toBe(6)
  })

  it('go with the monitor when it is merged into another', async () => {
    expect(await getTargetStatistics('into', ...all)).toBeNull()
    await mergeMonitors('into', ['other'])
    expect(await getTargetById('other')).toBeNull()
    expect((await getTargetStatistics('into', ...all))!.sampleCount).toBe(1200)
  })

  it('go when they are past their own time, and a probe that was taken off with them', async () => {
    const listed = async () => (await db.all<{ probe: string }>('SELECT probe FROM target_probes WHERE target_id = ? ORDER BY probe', ['moved'])).map(row => row.probe)
    expect(await listed()).toEqual([far, 'local'])
    await cleanOldMeasurements(80, 90)
    expect(await listed()).toEqual(['local'])
    for (const [table, column] of [['hourly_readings', 'hour'], ['daily_readings', 'day']]) {
      const oldest = await db.get<{ at: number }>(`SELECT MIN(${column}) AS at FROM ${table}`)
      expect(oldest!.at).toBe(Math.floor((now - 90 * DAY) / DAY) * DAY)
    }
    expect((await getMeasurements('brief', ...all)).at(0)!.timestamp.getTime()).toBeGreaterThan(now - 81 * DAY)
  })

  it('go with the readings unless they are asked for, but for those that were', async () => {
    const readings = await count('measurements', 'brief')
    const [hours, days] = [await count('hourly_readings', 'brief'), await count('daily_readings', 'brief')]
    expect(await cleanOldMeasurements(70)).toBeGreaterThan(0)
    expect(readings - (await count('measurements', 'brief'))).toBe(1440)
    // Ten days of them. What was kept from before the 80 days is still there.
    expect(hours - (await count('hourly_readings', 'brief'))).toBe(240)
    expect(days - (await count('daily_readings', 'brief'))).toBe(10)
    expect((await getBucketedMeasurements('brief', new Date(now - 89 * DAY), new Date(now - 82 * DAY), HOUR)).length).toBeGreaterThan(150)
  })

  it('are put right when the clock was ahead', async () => {
    const was = await both('recent')
    await target('early')
    await storeMeasurements(history('early', {}, today + 5 * DAY, 144))
    while (await summariseNextDay(db, now + 10 * DAY));
    // Today is not over, and is still read as it is.
    expectSame(await both('recent'), was)
    expect(await count('daily_readings', 'early')).toBe(1)

    await summariseDays(db)
    expect(await count('daily_readings', 'early')).toBe(0)
    expect((await db.get<{ until: number }>('SELECT until FROM summary_state'))!.until).toBeLessThanOrEqual(today)
    expectSame(await both('recent'), was)
  })
})

describe('partsOf', () => {
  const state = { until: 100 * DAY, readingsFrom: 50 * DAY + HOUR / 2 }
  const parts = (from: number, to: number, grain: number) => partsOf(state, from, to, grain).map(part => [part.source.split('_')[0], part.from / HOUR, part.to / HOUR])

  it('reads the days that are over from their summaries, and the ends from the readings', () => {
    expect(parts(60 * DAY + 5 * HOUR, 100 * DAY + 7 * HOUR, DAY)).toEqual([
      ['measurements', 1445, 1464], ['daily', 1464, 2400], ['measurements', 2400, 2407],
    ])
    expect(parts(60 * DAY + HOUR / 2, 100 * DAY + 7 * HOUR, HOUR)).toEqual([
      ['measurements', 1440.5, 1441], ['hourly', 1441, 2400], ['measurements', 2400, 2407],
    ])
  })

  it('reads by the hour what is no longer there to be read', () => {
    expect(parts(40 * DAY + 5 * HOUR, 60 * DAY + 2 * HOUR, DAY)).toEqual([['hourly', 965, 984], ['daily', 984, 1440], ['measurements', 1440, 1442]])
    expect(parts(50 * DAY - HOUR, 50 * DAY + 3 * HOUR, 0)).toEqual([['hourly', 1199, 1201], ['measurements', 1201, 1203]])
  })

  it('reads everything as it is with nothing summarised', () => {
    expect(partsOf({ until: 0, readingsFrom: 0 }, DAY, 90 * DAY, DAY)).toEqual([{ source: 'measurements', from: DAY, to: 90 * DAY }])
  })
})

describe('percentilesOf', () => {
  it('is within a hundredth of the real one, however wide the values', () => {
    const values = Array.from({ length: 5000 }, (_, i) => 0.02 * 1.0021 ** i).sort((a, b) => a - b)
    const steps: Steps = new Map()
    for (const value of values) steps.set(stepFor('latency', value), (steps.get(stepFor('latency', value)) ?? 0) + 1)
    for (const share of [0.1, 0.5, 0.9]) expect(percentilesOf('latency', steps, [share])[0]! / values[Math.round(share * 4999)]).toBeCloseTo(1, 1.7)
  })
  it('has nothing to say of nothing', () => expect(percentilesOf('latency', new Map(), [0.5])).toEqual([null]))
})
