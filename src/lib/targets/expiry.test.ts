import { describe, expect, it } from 'vitest'
import type { ProbeDetails } from '@/types/probe'
import { expiryOf, expiryRank, expiryText } from './expiry'

const DAY = 86_400_000
const at = new Date('2027-01-02T12:00:00Z')
const reading = (details: ProbeDetails) => ({ targetId: 't', timestamp: at, packetLoss: 0, latency: null, success: true, details })
const domain = (extra: object) => reading({ domain: { name: 'example.com', status: [], ...extra } })
const certificate = (days: number, issuer: string) => reading({ certificate: { altNames: [], validTo: at.getTime() + days * DAY, issuer } })

describe('when a monitor runs out', () => {
  it('counts the days of a registration, as its page does', () => {
    const expiry = expiryOf(domain({ expiresAt: at.getTime() + 214.9 * DAY, registrar: 'Example Registrar' }))
    expect(expiry).toMatchObject({ daysLeft: 214, heldWith: 'Example Registrar' })
    expect(expiryText(expiry)).toBe('214 days left')
    expect(expiryText(expiryOf(domain({ expiresAt: at.getTime() + 1.5 * DAY })))).toBe('1 day left')
    expect(expiryText(expiryOf(domain({ expiresAt: at.getTime() - 2.5 * DAY })))).toBe('3 days ago')
  })

  it('says what is not known, and never makes up a date', () => {
    expect(expiryText(expiryOf(domain({})))).toBe('No expiry date')
    expect(expiryOf(domain({ lookup: 'unregistered' }))).toEqual({ unregistered: true })
    expect(expiryOf(domain({ lookup: 'error' }))).toBeUndefined()
    expect(expiryOf(reading({ statusCode: 200 }))).toBeUndefined()
    expect(expiryOf(undefined)).toBeUndefined()
    expect(expiryText(undefined)).toBe('—')
  })

  it('goes by the certificate that runs out first, wherever it was seen', () => {
    const fine = certificate(80, 'A')
    expect(expiryOf({ ...fine, byProbe: { local: fine, far: certificate(5, 'B') } })).toMatchObject({ daysLeft: 5, heldWith: 'B' })
    expect(expiryOf({ ...fine, byFamily: { 4: fine, 6: certificate(-2, 'C') } })).toMatchObject({ daysLeft: -2, heldWith: 'C' })
  })

  it('puts a domain nobody holds first and no date last', () => {
    expect(expiryRank({ unregistered: true })).toBeLessThan(expiryRank({ daysLeft: -400 })!)
    expect(expiryRank({})).toBeNull()
  })
})
