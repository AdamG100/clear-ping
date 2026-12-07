import { describe, expect, it } from 'vitest'
import { isMonitorKind, kindOfProbe, MONITOR_KIND_INFO, MONITOR_KINDS } from './kinds'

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
