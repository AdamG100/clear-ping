import { describe, expect, it } from 'vitest'
import { hasOwnCadence, readingEvery, runsHereOnly } from './cadence'

describe('readingEvery', () => {
  it('is what was chosen for a kind that is probed on a schedule', () => {
    expect(readingEvery('ping', {}, 60)).toBe(60)
    expect(readingEvery('http', { scheme: 'https' }, 300)).toBe(300)
    expect(readingEvery('ssl', { port: 443 }, 900)).toBe(900)
  })

  it('is about as often as a cron job runs, within a minute and a day', () => {
    expect(readingEvery('heartbeat', { period: 3600 }, 300)).toBe(3600)
    expect(readingEvery('heartbeat', { period: 60 }, 300)).toBe(60)
    expect(readingEvery('heartbeat', { period: 30 * 86400 }, 300)).toBe(86400)
    expect(readingEvery('heartbeat', undefined, 300)).toBe(3600)
  })

  it('is twice a day for a domain, whatever was chosen', () => {
    expect(readingEvery('domainExpiry', {}, 30)).toBe(43200)
    expect(readingEvery('domainExpiry', {}, 3600)).toBe(43200)
  })
})

describe('kinds with their own pace and place', () => {
  it('are a cron job and a domain', () => {
    expect(hasOwnCadence('heartbeat')).toBe(true)
    expect(hasOwnCadence('domainExpiry')).toBe(true)
    expect(hasOwnCadence('ssl')).toBe(false)
    expect(runsHereOnly('heartbeat')).toBe(true)
    expect(runsHereOnly('domainExpiry')).toBe(true)
    expect(runsHereOnly('ping')).toBe(false)
  })
})
