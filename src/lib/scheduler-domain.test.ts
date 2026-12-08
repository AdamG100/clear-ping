import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { ProbeResult, Target } from '@/types/probe'

const domain = {
  id: 'dom1',
  name: 'Example domain',
  host: 'example.com',
  probeType: 'domainExpiry',
  probeConfig: {},
  interval: 43200,
  status: 'active',
  ipVersion: 'auto',
  probes: [{ id: 'local', position: 0 }],
} as unknown as Target

const stored: { targetId: string; success: boolean }[] = []
let next: ProbeResult[] = []

vi.mock('./db/database', () => ({
  getAllTargets: vi.fn(async () => [domain]),
  storeMeasurements: vi.fn(async (rows: typeof stored) => { stored.push(...rows) }),
  cleanOldMeasurements: vi.fn(async () => 0),
  getNeverAnswered: vi.fn(async () => new Set()),
  getDatabase: vi.fn(async () => ({
    all: (_sql: string, _params: unknown[], callback: (err: null, rows: unknown[]) => void) => callback(null, []),
    run: (_sql: string, _params: unknown[], callback: (err: null) => void) => callback(null),
  })),
}))
vi.mock('./probes/probe', () => ({ executeProbes: vi.fn(async () => next) }))
vi.mock('./probe-agents/client', async () => {
  const { executeProbes } = await import('./probes/probe')
  return {
    ProbeAgentUnavailableError: class extends Error {},
    checkProbeAgent: vi.fn(async () => 'offline'),
    runProbes: vi.fn(async (probed: Target) => executeProbes(probed)),
  }
})
vi.mock('./probe-agents/store', () => ({
  pairedProbeAgentConnections: vi.fn(async () => []),
  getProbeAgentConnection: vi.fn(async () => null),
  cleanOldProbeAgentOutages: vi.fn(async () => 0),
}))
vi.mock('./alerts/outbox', () => ({ queueAlert: vi.fn(), flushAlerts: vi.fn(async () => undefined) }))
vi.mock('./alerts/store', () => ({ evaluateAlerts: vi.fn(async () => []), dispatchAlert: vi.fn(), asksForTrace: vi.fn(() => false), shouldTraceOnAlert: vi.fn(() => false), getAlerts: vi.fn(async () => []) }))
vi.mock('./traceroute/store', () => ({ ensureTracerouteSchema: vi.fn(), cleanOldTraceroutes: vi.fn(), traceAndStore: vi.fn(), lastAlertTraceAt: vi.fn(async () => null), trimAlertTraces: vi.fn() }))

const { getScheduler } = await import('./scheduler')
const { evaluateAlerts } = await import('./alerts/store')

const reading = (over: Partial<ProbeResult>): ProbeResult => ({ targetId: 'dom1', timestamp: new Date(), latency: null, packetLoss: 0, jitter: null, success: true, ...over })

describe('a domain expiry monitor on the schedule', () => {
  beforeEach(async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {})
    stored.length = 0
    vi.mocked(evaluateAlerts).mockClear()
    await getScheduler().reloadTargets()
  })

  it('keeps what the registry said, and alerts on it', async () => {
    next = [reading({ details: { domain: { name: 'example.com', status: [], expiresAt: Date.now() + 86_400_000 * 20 } } })]
    await getScheduler().forceProbe('dom1')
    expect(stored).toHaveLength(1)
    expect(evaluateAlerts).toHaveBeenCalledTimes(1)
  })

  it('keeps a domain that is not registered as down', async () => {
    next = [reading({ success: false, packetLoss: 100, errorMessage: 'No registration was found', details: { domain: { name: 'example.com', status: [], lookup: 'unregistered' } } })]
    await getScheduler().forceProbe('dom1')
    expect(stored).toMatchObject([{ success: false }])
  })

  it('keeps nothing, and alerts on nothing, for an ending with no RDAP service', async () => {
    next = [reading({ success: false, packetLoss: 100, errorMessage: '.de has no RDAP service', details: { domain: { name: 'example.de', status: [], lookup: 'unsupported' } } })]
    await getScheduler().forceProbe('dom1')
    expect(stored).toHaveLength(0)
    expect(evaluateAlerts).not.toHaveBeenCalled()
  })

  it('keeps nothing for a lookup that could not be made, rather than calling the domain down', async () => {
    next = [reading({ success: false, packetLoss: 100, errorMessage: 'The lookup failed', details: { domain: { name: 'example.com', status: [], lookup: 'error' } } })]
    await getScheduler().forceProbe('dom1')
    expect(stored).toHaveLength(0)
    expect(evaluateAlerts).not.toHaveBeenCalled()
  })
})
