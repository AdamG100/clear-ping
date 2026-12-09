import { describe, expect, it } from 'vitest'
import { isBlacklistMonitor, isMonitorKind, kindOfProbe, MONITOR_KIND_INFO, MONITOR_KINDS } from './kinds'

describe('isBlacklistMonitor', () => {
  it('is true for a blacklist check and no other monitor', () => {
    expect(isBlacklistMonitor({ probeType: 'blacklist' })).toBe(true)
    expect(isBlacklistMonitor({ probeType: 'domainExpiry' })).toBe(false)
    expect(isBlacklistMonitor({ probeType: 'ping' })).toBe(false)
  })
})

describe('monitor kinds', () => {
  it('has a card for every kind, and each kind round-trips through its probe type', () => {
    for (const kind of MONITOR_KINDS) {
      const info = MONITOR_KIND_INFO[kind]
      expect(info.id).toBe(kind)
      expect(kindOfProbe(info.probeType, info.probeConfig)).toBe(kind)
    }
  })

  it('tells an API from a website by its setting', () => {
    expect(kindOfProbe('http', { api: true })).toBe('api')
    expect(kindOfProbe('http', {})).toBe('website')
    expect(kindOfProbe('http', null)).toBe('website')
  })

  it('knows only its own names', () => {
    expect(isMonitorKind('cron')).toBe(true)
    expect(isMonitorKind('heartbeat')).toBe(false)
    expect(isMonitorKind(undefined)).toBe(false)
  })
})
