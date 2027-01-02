import { describe, expect, it } from 'vitest'
import type { Target } from '@/types/probe'
import { expiryNeedsAttention, groupTrouble } from './group-standing'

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

describe('what is wrong in a group', () => {
  it('is its worst monitor, with the rest in the detail', () => {
    expect(groupTrouble([up(), down(), domain(-3), domain(12)])).toEqual({ label: '2 down', tone: 'danger', detail: '2 down, 1 expiring, 1 up' })
    expect(groupTrouble([up(), domain(12)])).toMatchObject({ label: '1 expiring', tone: 'warning' })
    expect(groupTrouble([monitor({ onHold: 'its probe agent is down' })])).toEqual({ label: '1 on hold', tone: 'warning', detail: null })
    expect(groupTrouble([monitor({ sustainedLoss: { losing: 1, reporting: 1 } })])).toMatchObject({ label: '1 degraded', tone: 'warning' })
  })

  it('is nothing while the group is well', () => {
    expect(groupTrouble([up(), domain(200)])).toBeNull()
    expect(groupTrouble([up(), paused(), monitor({ isOnline: undefined })])).toBeNull()
    expect(groupTrouble([domain(5, { status: 'paused' })])).toBeNull()
    expect(groupTrouble([])).toBeNull()
  })

  it('says when a domain or certificate needs looking at', () => {
    expect(expiryNeedsAttention([domain(200), down()])).toBe(false)
    expect(expiryNeedsAttention([domain(29)])).toBe(true)
    expect(expiryNeedsAttention([domain(-1)])).toBe(true)
  })
})
