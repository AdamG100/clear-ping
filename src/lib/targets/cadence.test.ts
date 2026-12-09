import { describe, expect, it } from 'vitest'
import { hasOwnCadence, rangeFor, readingEvery, runsHereOnly } from './cadence'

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

describe('rangeFor', () => {
  it('keeps the range chosen when the monitor has readings enough for it', () => {
    expect(rangeFor('ping', {}, 60, '1h')).toBe('1h')
    expect(rangeFor('http', {}, 300, '6h')).toBe('6h')
  })

  it('widens it to hold a few readings of a slow monitor', () => {
    expect(rangeFor('heartbeat', { period: 86_400 }, 3600, '1h')).toBe('7d')
    expect(rangeFor('heartbeat', { period: 3600 }, 3600, '1h')).toBe('3h')
    expect(rangeFor('heartbeat', { period: 3600 }, 3600, '24h')).toBe('24h')
    expect(rangeFor('ssl', {}, 3600, '1h')).toBe('3h')
  })

  it('is always the last 30 days for a domain', () => {
    expect(rangeFor('domainExpiry', {}, 43_200, '1h')).toBe('30d')
    expect(rangeFor('domainExpiry', {}, 43_200, '90d')).toBe('30d')
  })
})

describe('a blacklist monitor', () => {
  it('is read every 6 hours unless its settings say 1 to 24, whatever interval was chosen', () => {
    expect(readingEvery('blacklist', {}, 30)).toBe(6 * 3600)
    expect(readingEvery('blacklist', { checkHours: 1 }, 3600)).toBe(3600)
    expect(readingEvery('blacklist', { checkHours: 24 }, 60)).toBe(86_400)
  })

  it('has its own pace and place, and a page with the last 30 days', () => {
    expect(hasOwnCadence('blacklist')).toBe(true)
    expect(runsHereOnly('blacklist')).toBe(true)
    expect(rangeFor('blacklist', {}, 21_600, '1h')).toBe('30d')
  })
})
