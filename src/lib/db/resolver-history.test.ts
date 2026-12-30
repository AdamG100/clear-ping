import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { DnsResolver, DnsResolverReading, ProbeMeasurement, Target } from '@/types/probe'
import { resolverSeries } from '../charts/dns-resolver-series'
import { cleanOldMeasurements, createTarget, getResolverRounds, getResolverSeries, getTargetById, storeMeasurements } from './database'
import { closeDatabase, initDatabase } from './open'

const HOUR = 3_600_000
const DAY = 24 * HOUR
const now = Date.now()
// On the hour: with the readings gone, that is how finely a period can begin.
const start = new Date(Math.floor((now - 40 * DAY) / HOUR) * HOUR)
const end = new Date(now)
const resolvers: DnsResolver[] = [
  { name: 'First', protocol: 'udp', server: '192.0.2.10' },
  { name: 'Second', protocol: 'udp', server: '192.0.2.11' },
]

/** Every half an hour for forty days: one resolver renamed on the way, one taken off, and one that now and then fails. */
const readings = Array.from({ length: 40 * 48 }, (_, i) => {
  const of = (label: string, server: string, latency: number | null, loss = 0): DnsResolverReading => ({ label, protocol: 'udp', server, latency, loss, answers: ['192.0.2.99'] })
  const told = [
    of(i < 900 ? 'Old name' : 'First', '192.0.2.10', 4 + (i % 13) / 3, i % 50 === 0 ? 33 : 0),
    of('Second', '192.0.2.11', i % 60 === 0 ? null : 20 + 8 * Math.sin(i / 40), i % 60 === 0 ? 100 : 0),
    ...(i < 1200 ? [of('Third', '192.0.2.12', 50 + (i % 7))] : []),
  ]
  return { targetId: 'dns', timestamp: new Date(start.getTime() + 1000 + i * 1_800_000), success: true, latency: 5, packetLoss: 0, family: 4, details: { resolvers: told } } as ProbeMeasurement
})

let target: Target
beforeAll(async () => {
  const db = await initDatabase()
  await createTarget({ id: 'dns', name: 'dns', host: 'example.net', probeType: 'dns', interval: 1800, status: 'active', probeConfig: { resolvers } })
  await storeMeasurements(readings)
  // Damaged, and nothing at all: neither stops the rest of its day from being read.
  await db.run(`INSERT INTO measurements (target_id, timestamp, success, details) VALUES ('dns', ?, 1, '{"resolvers":[{"label":'), ('dns', ?, 1, '{"resolvers":7}')`, [now - 9 * DAY, now - 8 * DAY])
  target = (await getTargetById('dns'))!
})
afterAll(closeDatabase)

describe('getResolverSeries', () => {
  it('says the same from the summaries as from every reading, also once those are gone', async () => {
    const width = 6 * HOUR
    const rounds = await getResolverRounds('dns', start, end)
    const whole = resolverSeries('dns', rounds, width, resolvers)
    expect(whole.map(line => line.label)).toEqual(['First DNS', 'Second DNS', 'Third'])

    for (const keep of [90, 30]) {
      await cleanOldMeasurements(keep, null)
      for (const every of [width, 2 * DAY]) {
        const wanted = resolverSeries('dns', rounds, every, resolvers)
        const lines = await getResolverSeries(target, start, end, every)
        expect(lines.map(line => line.label)).toEqual(['First DNS', 'Second DNS', 'Third'])
        lines.forEach((line, at) => {
          const { medianLatency, latencyP10, latencyP90, ...exact } = line.statistics
          const was = wanted[at].statistics
          expect(exact.sampleCount).toBe(was.sampleCount)
          expect(exact).toMatchObject({ failedProbes: was.failedProbes, lossyProbes: was.lossyProbes, lossBands: was.lossBands, lastProbe: was.lastProbe, maxPacketLoss: was.maxPacketLoss })
          for (const part of ['avgLatency', 'minLatency', 'maxLatency', 'packetLoss', 'uptime'] as const) expect(exact[part]!, part).toBeCloseTo(was[part]!, 3)
          expect(medianLatency! / was.medianLatency!).toBeCloseTo(1, 1.7)
          expect(latencyP10! / was.latencyP10!).toBeCloseTo(1, 1.7)
          expect(latencyP90! / was.latencyP90!).toBeCloseTo(1, 1.7)
          expect(line.buckets.map(bucket => [bucket.timestamp, bucket.sampleCount])).toEqual(wanted[at].buckets.map(bucket => [bucket.timestamp, bucket.sampleCount]))
          line.buckets.forEach((bucket, i) => {
            expect(bucket.latency!).toBeCloseTo(wanted[at].buckets[i].latency!, 2)
            expect(bucket.packetLoss).toBeCloseTo(wanted[at].buckets[i].packetLoss, 2)
          })
        })
      }
    }
  })
})
