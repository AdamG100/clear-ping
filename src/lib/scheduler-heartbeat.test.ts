import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Target } from '@/types/probe'

const job = {
  id: 'cron1',
  name: 'Nightly backup',
  host: 'cron-abcd1234',
  probeType: 'heartbeat',
  probeConfig: { period: 3600, grace: 300 },
  interval: 300,
  status: 'active',
  ipVersion: 'auto',
  probes: [{ id: 'local', position: 0 }],
} as unknown as Target

const stored: { targetId: string; success: boolean; errorMessage?: string }[] = []
let state: { lastPingAt: number | null; lastMissAt: number | null } = { lastPingAt: null, lastMissAt: null }

vi.mock('./db/database', () => ({
  getAllTargets: vi.fn(async () => [job]),
  storeMeasurements: vi.fn(async (rows: typeof stored) => { stored.push(...rows) }),
  cleanOldMeasurements: vi.fn(async () => 0),
  getNeverAnswered: vi.fn(async () => new Set()),
  getDatabase: vi.fn(async () => ({
    all: (_sql: string, _params: unknown[], callback: (err: null, rows: unknown[]) => void) => callback(null, []),
    run: (_sql: string, _params: unknown[], callback: (err: null) => void) => callback(null),
  })),
}))
vi.mock('./heartbeat/store', () => ({
  heartbeatStates: vi.fn(async () => new Map([['cron1', { targetId: 'cron1', token: 't', lastStartAt: null, ...state }]])),
  noteMissedRun: vi.fn(async (_id: string, at: number) => { state = { ...state, lastMissAt: at } }),
}))
vi.mock('./probes/probe', () => ({ executeProbes: vi.fn(async () => { throw new Error('a cron job is never probed') }) }))
vi.mock('./probe-agents/client', () => ({
  ProbeAgentUnavailableError: class extends Error {},
  checkProbeAgent: vi.fn(async () => 'offline'),
  runProbes: vi.fn(async () => { throw new Error('a cron job is never probed') }),
}))
vi.mock('./probe-agents/store', () => ({
  pairedProbeAgentConnections: vi.fn(async () => []),
  getProbeAgentConnection: vi.fn(async () => null),
  cleanOldProbeAgentOutages: vi.fn(async () => 0),
}))
vi.mock('./alerts/outbox', () => ({ queueAlert: vi.fn(), flushAlerts: vi.fn(async () => undefined) }))
vi.mock('./alerts/store', () => ({ evaluateAlerts: vi.fn(async () => []), dispatchAlert: vi.fn(), asksForTrace: vi.fn(() => false), shouldTraceOnAlert: vi.fn(() => false), getAlerts: vi.fn(async () => []) }))
vi.mock('./traceroute/store', () => ({ ensureTracerouteSchema: vi.fn(), cleanOldTraceroutes: vi.fn(), traceAndStore: vi.fn(), lastAlertTraceAt: vi.fn(async () => null), trimAlertTraces: vi.fn() }))

const { getScheduler } = await import('./scheduler')

const HOUR = 3_600_000

describe('a cron job that does not call in', () => {
  beforeEach(async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {})
    stored.length = 0
    state = { lastPingAt: null, lastMissAt: null }
    await getScheduler().reloadTargets()
  })

  it('is left alone until its time and grace are up', async () => {
    const scheduler = getScheduler()
    const armed = Date.now()
    await scheduler.checkHeartbeats(armed + HOUR)
    expect(stored).toHaveLength(0)
  })

  it('becomes a down reading that says how long it has been quiet, once, then again a period later', async () => {
    const scheduler = getScheduler()
    const armed = Date.now()
    await scheduler.checkHeartbeats(armed + HOUR + 301_000)
    expect(stored).toHaveLength(1)
    expect(stored[0]).toMatchObject({ targetId: 'cron1', success: false })
    expect(stored[0].errorMessage).toContain('No ping yet')

    // Looked at again at once: not said twice.
    await scheduler.checkHeartbeats(armed + HOUR + 320_000)
    expect(stored).toHaveLength(1)

    await scheduler.checkHeartbeats(armed + 2 * HOUR + 400_000)
    expect(stored).toHaveLength(2)
  })

  it('is not probed when it comes due, only waited for', async () => {
    const scheduler = getScheduler()
    scheduler.queueDueTargets(Date.now() + 10 * HOUR)
    expect(scheduler.getStatus().targets[0].isProbing).toBe(false)
  })

  it('is on time while it keeps calling in', async () => {
    const scheduler = getScheduler()
    const armed = Date.now()
    state = { lastPingAt: armed + HOUR - 1000, lastMissAt: null }
    await scheduler.checkHeartbeats(armed + HOUR + 400_000)
    expect(stored).toHaveLength(0)
  })
})
