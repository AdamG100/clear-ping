import type { GameServerInfo, ProbeDetails, ProbeMeasurement } from '../../src/types/probe'
import type { DemoMonitor } from './monitors'
import { blacklistById, isSndsList, listsFor } from '../../src/lib/probes/blacklist/lists'

/**
 * Two days of made-up readings for a demo monitor, ending at a moment given:
 * believable latency, an evening slowdown, stretches of loss, a spike, and a
 * monitor that is down now. Pure and seeded, so the same call gives the same
 * readings. The sample counts and percentiles are worked out from individual
 * packets, as the probes do.
 */

export const HOURS_OF_READINGS = 48

/** A small seeded random generator (mulberry32): the same seed, the same run. */
export function seeded(seed: number): () => number {
  let state = seed >>> 0
  return () => {
    state = (state + 0x6d2b79f5) >>> 0
    let t = state
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** A seed from a name, so each monitor has a run of its own. */
export function seedOf(text: string): number {
  let hash = 2166136261
  for (const character of text) hash = Math.imul(hash ^ character.charCodeAt(0), 16777619)
  return hash >>> 0
}

function gaussian(random: () => number): number {
  const u = Math.max(random(), 1e-9)
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * random())
}

/** How much slower it is at this hour of the local day: 0 at night, 1 at the height of the evening. */
export function eveningShare(at: number): number {
  const date = new Date(at)
  const hour = date.getHours() + date.getMinutes() / 60
  const distance = Math.min(Math.abs(hour - 20.5), 24 - Math.abs(hour - 20.5))
  return Math.exp(-((distance / 2.2) ** 2))
}

const percentile = (sorted: number[], share: number): number => sorted[Math.min(sorted.length - 1, Math.floor(share * sorted.length))]

const round = (value: number, places = 2): number => Math.round(value * 10 ** places) / 10 ** places

/** What each kind sends in one reading, to work out its loss and spread from. */
function packetsOf(monitor: DemoMonitor): number {
  return monitor.probeType === 'ping' ? 20 : 5
}

export type DemoReading = Omit<ProbeMeasurement, 'targetId'>

/** How much slower a probe is than the local one: farther away, a little more. */
const PROBE_FACTOR: Record<string, number> = { local: 1, frankfurt: 1.15, singapore: 3.4, branch: 1 }

function inTrouble(monitor: DemoMonitor, at: number, now: number) {
  return (monitor.trouble ?? []).find(each => at >= now - (each.startMinutesAgo * 60_000) && at < now - (each.startMinutesAgo - each.minutes) * 60_000)
}

const GAME: GameServerInfo = { name: 'Example Games #1', game: 'Counter-Strike 2', map: 'de_dust2', maxPlayers: 24, version: '1.40.1.2' }

/** The extra a kind of probe learned in one reading. */
function detailsOf(monitor: DemoMonitor, at: number, now: number, mean: number, random: () => number): ProbeDetails | undefined {
  const day = 86_400_000
  switch (monitor.probeType) {
    case 'http':
      return {
        statusCode: 200,
        connectMs: round(mean * 0.18, 1),
        tlsMs: round(mean * 0.3, 1),
        waitMs: round(mean * 0.45, 1),
        certExpiresAt: now + 61 * day,
      }
    case 'dns':
      return { answers: ['192.0.2.80'] }
    case 'game': {
      if (monitor.config.gameQuery === 'minecraft') {
        return { gameServer: { name: 'Example Craft', game: 'Minecraft Java Edition', players: Math.round(6 + 14 * eveningShare(at) + random() * 3), maxPlayers: 40, version: '1.21.4' } }
      }
      return { gameServer: { ...GAME, players: Math.round(5 + 16 * eveningShare(at) + random() * 3) } }
    }
    case 'ssl':
      return {
        tlsProtocol: 'TLSv1.3',
        certificate: {
          subject: 'www.example.com',
          issuer: 'Example Trust CA',
          validFrom: now - 29 * day,
          validTo: now + 61 * day,
          daysLeft: 61 - Math.floor((now - at) / day),
          altNames: ['www.example.com', 'example.com'],
        },
      }
    default:
      return undefined
  }
}

/** The readings of one monitor from one probe, oldest first. */
export function readingsFor(monitor: DemoMonitor, probe: string, now: number): DemoReading[] {
  const random = seeded(seedOf(`${monitor.key}/${probe}`))
  if (monitor.probeType === 'heartbeat') return heartbeatReadings(monitor, now, random)
  if (monitor.probeType === 'domainExpiry') return domainReadings(monitor, now)
  if (monitor.probeType === 'blacklist') return blacklistReadings(monitor, now)

  const readings: DemoReading[] = []
  const step = monitor.interval * 1000
  const probeFactor = PROBE_FACTOR[probe] ?? 1
  const packets = packetsOf(monitor)
  const start = now - HOURS_OF_READINGS * 3_600_000
  // Readings end a little before now, as the last one a probe took would have.
  const last = now - 20_000
  let drift = 0
  for (let at = last - Math.floor((last - start) / step) * step; at <= last; at += step) {
    // A slow wander, so no two stretches of the line are alike.
    drift = drift * 0.97 + gaussian(random) * 0.03
    const evening = 1 + (monitor.evening - 1) * eveningShare(at)
    const level = monitor.base * probeFactor * evening * Math.exp(drift)

    const base = { id: `${monitor.key}-${probe}-${at}`, timestamp: new Date(at), probe, family: 4 as const }
    const down = monitor.downMinutes !== undefined && at >= now - monitor.downMinutes * 60_000
    const trouble = inTrouble(monitor, at, now)
    const lossShare = down ? 100 : trouble ? trouble.loss : 0

    const replies: number[] = []
    for (let packet = 0; packet < packets; packet++) {
      if (random() * 100 < lossShare) continue
      replies.push(level * Math.exp(gaussian(random) * monitor.noise))
    }
    // Any share is possible, but a stretch of loss is not every packet lost.
    if (lossShare > 0 && lossShare < 100 && replies.length === 0) replies.push(level)

    const lost = Math.round(((packets - replies.length) / packets) * 100)
    if (replies.length === 0) {
      readings.push({
        ...base,
        latency: null,
        packetLoss: 100,
        jitter: null,
        success: false,
        errorMessage: monitor.probeType === 'ping' ? 'Request timed out' : 'Connection timed out',
      })
      continue
    }

    const spiked = monitor.spike && Math.abs(at - (now - monitor.spike.minutesAgo * 60_000)) < step / 2
    if (spiked) replies[0] = monitor.spike!.ms

    replies.sort((a, b) => a - b)
    const mean = replies.reduce((sum, value) => sum + value, 0) / replies.length
    let jitter = 0
    for (let i = 1; i < replies.length; i++) jitter += Math.abs(replies[i] - replies[i - 1])
    jitter = replies.length > 1 ? jitter / (replies.length - 1) : 0

    readings.push({
      ...base,
      latency: round(mean),
      minLatency: round(replies[0]),
      maxLatency: round(replies[replies.length - 1]),
      p10Latency: round(percentile(replies, 0.1)),
      p25Latency: round(percentile(replies, 0.25)),
      p50Latency: round(percentile(replies, 0.5)),
      p75Latency: round(percentile(replies, 0.75)),
      p90Latency: round(percentile(replies, 0.9)),
      packetLoss: lost,
      jitter: round(jitter),
      success: true,
      details: detailsOf(monitor, at, now, mean, random),
    })
  }
  return readings
}

/** A job that calls in on its schedule, with a run that never came if it has a stretch of trouble. */
function heartbeatReadings(monitor: DemoMonitor, now: number, random: () => number): DemoReading[] {
  const period = (monitor.config.period ?? 3600) * 1000
  const grace = (monitor.config.grace ?? 300) * 1000
  const start = now - HOURS_OF_READINGS * 3_600_000
  const readings: DemoReading[] = []
  const runAt = new Date(now)
  // The nightly job runs at ten past two, the hourly one at five past.
  if (period >= 86_400_000) runAt.setHours(2, 10, 0, 0)
  else runAt.setMinutes(5, 0, 0)
  let run = runAt.getTime()
  if (run > now) run -= period
  const runs: number[] = []
  for (; run > start - period; run -= period) runs.unshift(run)

  // A run that does not come: the one nearest each stretch of trouble.
  const skipped = new Set(
    (monitor.trouble ?? []).map(each => runs.reduce((nearest, at) => (Math.abs(at - (now - each.startMinutesAgo * 60_000)) < Math.abs(nearest - (now - each.startMinutesAgo * 60_000)) ? at : nearest), runs[0]))
  )
  let previous: number | null = null
  for (const at of runs) {
    if (skipped.has(at)) {
      // Nothing was heard: the run is noted as missed once its grace has passed.
      if (previous !== null) {
        const missedAt = previous + period + grace
        readings.push({
          id: `${monitor.key}-missed-${missedAt}`,
          timestamp: new Date(missedAt),
          probe: 'local',
          latency: null,
          packetLoss: 100,
          jitter: null,
          success: false,
          errorMessage: 'No call arrived in time',
          details: { heartbeat: { event: 'missed' } },
        })
      }
      continue
    }
    const runMs = period >= 86_400_000 ? Math.round(180_000 + random() * 60_000) : Math.round(18_000 + random() * 14_000)
    readings.push({
      id: `${monitor.key}-${at}`,
      timestamp: new Date(at),
      probe: 'local',
      latency: null,
      packetLoss: 0,
      jitter: null,
      success: true,
      details: { heartbeat: { event: 'ping', runMs } },
    })
    previous = at
  }
  return readings.filter(reading => reading.timestamp.getTime() >= start && reading.timestamp.getTime() <= now)
}

/** The lists the test entry 127.0.0.2 is on: every DNS blocklist answers for it. */
const LISTED_ON = ['zen', 'barracuda', 'dronebl']

/** Blocklists asked every six hours: the test entry is on three of them, the other address on none. */
function blacklistReadings(monitor: DemoMonitor, now: number): DemoReading[] {
  const listed = monitor.host === '127.0.0.2'
  const asked = listsFor('ip').filter(list => !isSndsList(list))
  const readings: DemoReading[] = []
  for (let at = now - 20_000; at >= now - HOURS_OF_READINGS * 3_600_000; at -= 6 * 3_600_000) {
    readings.unshift({
      id: `${monitor.key}-${at}`,
      timestamp: new Date(at),
      probe: 'local',
      latency: null,
      packetLoss: 0,
      jitter: null,
      success: !listed,
      errorMessage: listed ? `Listed on ${LISTED_ON.length}: ${LISTED_ON.map(id => blacklistById(id)?.name).join(', ')}` : undefined,
      details: {
        blacklist: {
          checked: asked.length,
          addresses: 1,
          results: asked.map(list => listed && LISTED_ON.includes(list.id)
            ? { list: list.id, state: 'listed' as const, hits: [{ address: monitor.host, codes: ['127.0.0.2'], reason: 'Listed as a test entry' }] }
            : { list: list.id, state: 'clean' as const }),
          names: { [monitor.host]: listed ? 'test.example.net' : 'mail.example.net' },
        },
      },
    })
  }
  return readings
}

/** A registration looked up twice a day. */
function domainReadings(monitor: DemoMonitor, now: number): DemoReading[] {
  const day = 86_400_000
  const readings: DemoReading[] = []
  for (let at = now - 20_000; at >= now - HOURS_OF_READINGS * 3_600_000; at -= 12 * 3_600_000) {
    const expiresAt = now + 214 * day
    readings.unshift({
      id: `${monitor.key}-${at}`,
      timestamp: new Date(at),
      probe: 'local',
      latency: null,
      packetLoss: 0,
      jitter: null,
      success: true,
      details: {
        domain: {
          name: monitor.host,
          expiresAt,
          registeredAt: now - 1480 * day,
          daysLeft: Math.floor((expiresAt - at) / day),
          registrar: 'Example Registrar, Inc.',
          status: ['client transfer prohibited'],
        },
      },
    })
  }
  return readings
}
