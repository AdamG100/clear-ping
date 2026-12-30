import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { ProbeMeasurement } from '@/types/probe'
import { analyzeLoss } from '../reports/loss'
import { createTarget, getProbeReadings, storeMeasurements } from './database'
import { getLossReadings } from './loss-readings'
import { closeDatabase, initDatabase } from './open'
import { summariseDays } from './summaries'

const MINUTE = 60_000
const DAY = 1440 * MINUTE
const end = new Date()
const start = new Date(end.getTime() - 20 * DAY)

/** Five-minute readings with `lost` saying what each loses, and a stretch with none at all in the middle of some trouble. */
const series = (targetId: string, lost: (i: number) => number, over: Partial<ProbeMeasurement> = {}) =>
  Array.from({ length: 20 * 288 }, (_, i) => i)
    .filter(i => i < 1003 || i > 1100)
    .map(i => {
      const packetLoss = lost(i)
      return {
        targetId, timestamp: new Date(start.getTime() + 1000 + i * 5 * MINUTE), success: packetLoss < 100, latency: packetLoss < 100 ? 10 : null, packetLoss,
        family: 4, errorMessage: packetLoss < 100 ? undefined : 'Request timed out.', ...over,
      } as ProbeMeasurement
    })
/** Spells, single packets, one just before the gap, and trouble that is still going on. */
const uneven = (i: number) => (i % 700 < 5 && i % 700 !== 3 ? 100 : i % 311 === 0 ? 10 : i >= 1000 && i < 1003 ? 50 : i > 5757 ? 100 : 0)

beforeAll(async () => {
  const db = await initDatabase()
  for (const id of ['good', 'bad', 'both', 'fine']) await createTarget({ id, name: id, host: '192.0.2.1', probeType: 'ping', interval: 300, status: 'active' })
  await storeMeasurements([
    ...series('good', uneven),
    ...series('bad', i => (i % 3 === 0 ? 30 : 0)),
    ...series('both', uneven), ...series('both', i => uneven(i + 1), { family: 6 }),
    ...series('fine', () => 0),
  ])
  await summariseDays(db)
})
afterAll(closeDatabase)

describe('getLossReadings', () => {
  // A whole hour from UTC, and one that is not.
  for (const timeZone of ['Africa/Johannesburg', 'Asia/Kolkata']) {
    it.each([['good', undefined], ['bad', undefined], ['both', 4 as const], ['both', 6 as const], ['fine', undefined]])(`finds in %s (%s) what every reading says, in ${timeZone}`, async (id, family) => {
      const options = { intervalMs: 5 * MINUTE, timeZone, packetsPerProbe: 10, neighbours: [] }
      const every = await getProbeReadings(id, start, end, { probe: 'local', family })
      const { hours, ...found } = analyzeLoss(await getLossReadings(id, start, end, { probe: 'local', family }), options)
      const perReading = Map.groupBy(every, reading => Math.floor(reading.timestamp / (15 * MINUTE)) * 15 * MINUTE)
      const whole = analyzeLoss({
        told: every,
        period: { readings: every.length, first: every[0].timestamp, last: every.at(-1)!.timestamp, hours: [...perReading].map(([at, inIt]) => ({ at, readings: inIt.length })) },
      }, options)
      expect(found).toEqual({ ...whole, hours: undefined })
      expect(hours.map(hour => hour.affected)).toEqual(analyzeLoss(await getLossReadings(id, start, end, { probe: 'local', family }), options).hours.map(hour => hour.affected))
      expect(hours.reduce((sum, hour) => sum + hour.probes, 0)).toBeCloseTo(every.length, -2)
    })
  }

  it('reads only what lost something and what came after it', async () => {
    const { told, period } = await getLossReadings('good', start, end, { probe: 'local' })
    expect(period.readings).toBe(5662)
    expect(told.length).toBeLessThan(400)
    expect((await getLossReadings('fine', start, end, { probe: 'local' })).told).toEqual([])
  })
})
