import { describe, expect, it } from 'vitest'
import { DEMO_ACCOUNTS, DEMO_ALERTS, DEMO_MONITORS, DEMO_PROBE_AGENTS } from './monitors'
import { HOURS_OF_READINGS, readingsFor } from './readings'

const DOCUMENTATION_V4 = /^(192\.0\.2|198\.51\.100|203\.0\.113)\.\d{1,3}$/
const DOCUMENTATION_NAME = /(^|\.)example\.(com|net|org)$/

// 127.0.0.2 is the entry every DNS blocklist lists on purpose, for testing.
const isMadeUp = (host: string) => host === '127.0.0.2' || DOCUMENTATION_V4.test(host) || DOCUMENTATION_NAME.test(host) || host.startsWith('2001:db8:') || /^cron-/.test(host)

describe('the demo installation', () => {
  it('names only documentation addresses and example domains', () => {
    for (const monitor of DEMO_MONITORS) expect(isMadeUp(monitor.host), monitor.host).toBe(true)
    for (const agent of DEMO_PROBE_AGENTS) {
      expect(isMadeUp(agent.address), agent.address).toBe(true)
      expect(isMadeUp(agent.hostname), agent.hostname).toBe(true)
    }
  })

  it('covers every kind the guides show, in nested groups', () => {
    const kinds = new Set<string>(DEMO_MONITORS.map(monitor => (monitor.probeType === 'http' && monitor.config.api ? 'api' : monitor.probeType)))
    for (const kind of ['ping', 'tcp', 'http', 'api', 'dns', 'game', 'ssl', 'domainExpiry', 'blacklist', 'heartbeat']) expect(kinds.has(kind), kind).toBe(true)
    expect(DEMO_MONITORS.some(monitor => monitor.group.includes('/'))).toBe(true)
  })

  it('refers only to monitors and probes that exist', () => {
    const keys = new Set(DEMO_MONITORS.map(monitor => monitor.key))
    const probes = new Set(['local', ...DEMO_PROBE_AGENTS.map(agent => agent.key)])
    for (const alert of DEMO_ALERTS) for (const key of [...alert.monitors, ...alert.firing]) expect(keys.has(key), key).toBe(true)
    for (const monitor of DEMO_MONITORS) for (const probe of monitor.probes) expect(probes.has(probe), probe).toBe(true)
  })

  it('has an admin, an editor and two viewers', () => {
    expect(DEMO_ACCOUNTS.map(account => account.role).sort()).toEqual(['admin', 'editor', 'viewer', 'viewer'])
  })
})

describe('the demo readings', () => {
  const now = Date.UTC(2026, 11, 8, 12, 0, 0)
  const router = DEMO_MONITORS.find(monitor => monitor.key === 'router')!
  const vpn = DEMO_MONITORS.find(monitor => monitor.key === 'vpn')!
  const web = DEMO_MONITORS.find(monitor => monitor.key === 'web')!

  it('are the same every time and end at the moment given', () => {
    const first = readingsFor(router, 'local', now)
    expect(readingsFor(router, 'local', now)).toEqual(first)
    expect(first.at(-1)!.timestamp.getTime()).toBeLessThanOrEqual(now)
    expect(first[0].timestamp.getTime()).toBeGreaterThanOrEqual(now - HOURS_OF_READINGS * 3_600_000)
  })

  it('show a monitor that is down now, and one spike', () => {
    expect(readingsFor(vpn, 'local', now).at(-1)!.success).toBe(false)
    expect(Math.max(...readingsFor(web, 'local', now).map(reading => reading.maxLatency ?? 0))).toBeGreaterThan(1000)
  })
})
