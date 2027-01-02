import { describe, expect, it } from 'vitest'
import type { Target } from '@/types/probe'
import { expiryNeedsAttention, groupStanding, groupUptime, nextToExpire } from './group-standing'

let next = 0
const monitor = (over: Partial<Target>) => {
  const id = `m${next++}`
  return { id, name: id, probeType: 'ping' as const, status: 'active' as const, isOnline: true, ...over }
}
const domain = (daysLeft: number, over: Partial<Target> = {}) =>
  monitor({ probeType: 'domainExpiry', isOnline: daysLeft >= 0, expiry: { daysLeft }, ...over })
const up = () => monitor({})
const down = () => monitor({ isOnline: false })
const paused = () => monitor({ status: 'paused' })

describe('how a group stands', () => {
  it('is its worst monitor, with the rest in the detail', () => {
    expect(groupStanding([up(), up(), domain(200)])).toEqual({ label: 'All up', tone: 'success', detail: null })
    expect(groupStanding([up(), down(), domain(-3), domain(12)])).toEqual({ label: '2 down', tone: 'danger', detail: '2 down, 1 expiring, 1 up' })
    expect(groupStanding([up(), domain(12)])).toMatchObject({ label: '1 expiring', tone: 'warning' })
    expect(groupStanding([down()])).toMatchObject({ label: '1 down', tone: 'danger' })
  })

  it('does not say all are up when some are not being watched', () => {
    expect(groupStanding([up(), paused()])).toEqual({ label: '1 up', tone: 'success', detail: '1 up, 1 paused' })
    expect(groupStanding([paused(), domain(5, { status: 'paused' })])).toMatchObject({ label: 'All paused', tone: 'neutral' })
    expect(groupStanding([monitor({ isOnline: undefined })])).toMatchObject({ label: 'All pending', tone: 'neutral' })
    expect(groupStanding([])).toMatchObject({ label: null })
  })

  it('averages uptime without domains and certificates', () => {
    const [a, b, c, unread] = [up(), up(), domain(200), up()]
    const uptimes = new Map([[a.id, 100], [b.id, 90], [c.id, 0]])
    expect(groupUptime([a, b, c, unread], id => uptimes.get(id))).toBe(95)
    expect(groupUptime([c], id => uptimes.get(id))).toBeNull()
  })

  it('finds what runs out next', () => {
    const soon = domain(12)
    expect(nextToExpire([domain(200), soon, domain(-5), domain(3, { status: 'paused' }), up()])).toBe(soon)
    const lately = domain(-5)
    expect(nextToExpire([domain(-400), lately])).toBe(lately)
    expect(nextToExpire([up()])).toBeUndefined()
  })

  it('says when a domain or certificate needs looking at', () => {
    expect(expiryNeedsAttention([domain(200), down()])).toBe(false)
    expect(expiryNeedsAttention([domain(29)])).toBe(true)
    expect(expiryNeedsAttention([domain(-1)])).toBe(true)
  })
})
