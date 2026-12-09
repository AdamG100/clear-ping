import { describe, expect, it } from 'vitest'
import { DQS_KEY_HEADER, dqsKeyOf, hasDqsKey, validateBlacklistSettings } from './settings'
import { DEFAULT_BLACKLIST_IDS } from './lists'
import { blacklistCheckSeconds } from './cadence'

describe('validateBlacklistSettings', () => {
  it('needs an address it can ask about', () => {
    expect(validateBlacklistSettings('', {})).toMatchObject({ ok: false })
    expect(validateBlacklistSettings('192.0.2.0/16', {})).toMatchObject({ ok: false })
    expect(validateBlacklistSettings('192.0.2.0/24', {})).toEqual({ ok: true, config: {} })
    expect(validateBlacklistSettings('example.net', {})).toEqual({ ok: true, config: {} })
  })

  it('leaves the usual settings unsaid', () => {
    expect(validateBlacklistSettings('192.0.2.1', { checkHours: 6, lists: [...DEFAULT_BLACKLIST_IDS], resolver: '' })).toEqual({ ok: true, config: {} })
  })

  it('takes a number of hours from 1 to 24', () => {
    expect(validateBlacklistSettings('192.0.2.1', { checkHours: 1 })).toEqual({ ok: true, config: { checkHours: 1 } })
    expect(validateBlacklistSettings('192.0.2.1', { checkHours: 24 })).toEqual({ ok: true, config: { checkHours: 24 } })
    for (const bad of [0, 25, 1.5, '6', NaN]) expect(validateBlacklistSettings('192.0.2.1', { checkHours: bad }).ok).toBe(false)
  })

  it('keeps a choice of lists that is not the usual one, and refuses unknown ids or none', () => {
    const chosen = validateBlacklistSettings('192.0.2.1', { lists: ['zen', 'torexit'] })
    expect(chosen).toEqual({ ok: true, config: { lists: ['zen', 'torexit'] } })
    expect(validateBlacklistSettings('192.0.2.1', { lists: ['zen', 'made-up'] }).ok).toBe(false)
    expect(validateBlacklistSettings('192.0.2.1', { lists: [] }).ok).toBe(false)
    expect(validateBlacklistSettings('example.net', { lists: ['zen'] }).ok).toBe(false)
  })

  it('takes a DNS server that is an IP address', () => {
    expect(validateBlacklistSettings('192.0.2.1', { resolver: ' 192.0.2.53 ' })).toEqual({ ok: true, config: { resolver: '192.0.2.53' } })
    expect(validateBlacklistSettings('192.0.2.1', { resolver: '2001:db8::53' }).ok).toBe(true)
    expect(validateBlacklistSettings('192.0.2.1', { resolver: 'dns.example.net' }).ok).toBe(false)
  })

  it('keeps a DQS key as a secret value, and by name alone when it was not sent again', () => {
    const given = validateBlacklistSettings('192.0.2.1', { dqsKey: 'abcDEF1234' })
    expect(given).toEqual({ ok: true, config: { headers: [{ name: DQS_KEY_HEADER, value: 'abcDEF1234' }] } })
    expect(validateBlacklistSettings('192.0.2.1', { headers: [{ name: 'dqs-key' }] })).toEqual({ ok: true, config: { headers: [{ name: 'dqs-key' }] } })
    expect(validateBlacklistSettings('192.0.2.1', { headers: [{ name: 'X-Other', value: 'no' }] })).toEqual({ ok: true, config: {} })
    expect(validateBlacklistSettings('192.0.2.1', { dqsKey: 'not a key!' }).ok).toBe(false)
  })

  it('reads the key back from settings with its value put in', () => {
    expect(dqsKeyOf({ headers: [{ name: 'dqs-key', value: 'abc123' }] })).toBe('abc123')
    expect(dqsKeyOf({ headers: [{ name: 'dqs-key' }] })).toBeUndefined()
    expect(hasDqsKey({ headers: [{ name: 'dqs-key' }] })).toBe(true)
    expect(hasDqsKey({})).toBe(false)
  })
})

describe('blacklistCheckSeconds', () => {
  it('is every 6 hours unless said, and between 1 and 24 hours', () => {
    expect(blacklistCheckSeconds(undefined)).toBe(6 * 3600)
    expect(blacklistCheckSeconds(1)).toBe(3600)
    expect(blacklistCheckSeconds(24)).toBe(86_400)
    expect(blacklistCheckSeconds(0)).toBe(3600)
    expect(blacklistCheckSeconds(100)).toBe(86_400)
  })
})
