import { describe, expect, it } from 'vitest'
import type { AlertAction } from '@/types/alert-rules'
import { dueFollowUps } from './follow-up'

const MINUTE = 60_000
const fired = new Date('2026-08-14T12:00:00Z')
const minutesAfter = (minutes: number) => fired.getTime() + minutes * MINUTE

const alert = (actions: AlertAction[], quietHours?: { from: string; to: string; allowEscalation?: boolean }) => ({
  actions,
  notifyUrls: [],
  traceOnFire: false,
  traceCooldownMinutes: 15,
  traceKeepCount: 10,
  traceKeepDays: 30,
  quietHours: quietHours ?? null,
})

const notify: AlertAction = { type: 'notify', urls: ['discord://1/a'], repeatMinutes: 30 }
const escalate = (afterMinutes: number, url: string): AlertAction => ({ type: 'escalate', afterMinutes, urls: [url] })
const state = (over: { lastNotifiedAt?: Date | null; escalationsSent?: number } = {}) => ({ lastFiredAt: fired, lastNotifiedAt: fired, escalationsSent: 0, ...over })

describe('repeating', () => {
  it('is not due before the time is up, and is after', () => {
    expect(dueFollowUps(alert([notify]), state(), minutesAfter(29), 'UTC')).toEqual([])
    expect(dueFollowUps(alert([notify]), state(), minutesAfter(30), 'UTC')).toEqual([{ kind: 'repeat', urls: ['discord://1/a'] }])
  })

  it('counts from the last time it was told, so it goes on every so often and not at once after a restart', () => {
    const lastNotifiedAt = new Date(minutesAfter(30))
    expect(dueFollowUps(alert([notify]), state({ lastNotifiedAt }), minutesAfter(45), 'UTC')).toEqual([])
    expect(dueFollowUps(alert([notify]), state({ lastNotifiedAt }), minutesAfter(60), 'UTC')).toHaveLength(1)
  })

  it('never happens for a notify action that does not repeat', () => {
    expect(dueFollowUps(alert([{ type: 'notify', urls: ['discord://1/a'] }]), state(), minutesAfter(10_000), 'UTC')).toEqual([])
  })

  it('is held back in quiet hours, and is due the moment they end', () => {
    const quiet = { from: '12:00', to: '13:00' }
    expect(dueFollowUps(alert([notify], quiet), state(), minutesAfter(30), 'UTC')).toEqual([])
    expect(dueFollowUps(alert([notify], quiet), state(), minutesAfter(61), 'UTC')).toHaveLength(1)
  })
})

describe('escalating', () => {
  it('is due once its wait is up, counting from when it fired', () => {
    expect(dueFollowUps(alert([escalate(15, 'slack://a/b/c')]), state(), minutesAfter(14), 'UTC')).toEqual([])
    expect(dueFollowUps(alert([escalate(15, 'slack://a/b/c')]), state(), minutesAfter(15), 'UTC')).toEqual([
      { kind: 'escalation', urls: ['slack://a/b/c'], escalationsSent: 1 },
    ])
  })

  it('is sent once: not again when it has been sent', () => {
    expect(dueFollowUps(alert([escalate(15, 'slack://a/b/c')]), state({ escalationsSent: 1 }), minutesAfter(500), 'UTC')).toEqual([])
  })

  it('goes one after another, and together if they are all due at once', () => {
    const two = alert([escalate(15, 'slack://a/b/c'), escalate(60, 'mailto://x@example.net')])
    expect(dueFollowUps(two, state({ escalationsSent: 1 }), minutesAfter(30), 'UTC')).toEqual([])
    expect(dueFollowUps(two, state({ escalationsSent: 1 }), minutesAfter(60), 'UTC')).toEqual([
      { kind: 'escalation', urls: ['mailto://x@example.net'], escalationsSent: 2 },
    ])
    expect(dueFollowUps(two, state(), minutesAfter(90), 'UTC')).toEqual([
      { kind: 'escalation', urls: ['slack://a/b/c', 'mailto://x@example.net'], escalationsSent: 2 },
    ])
  })

  it('is held back in quiet hours unless the alert lets escalations through', () => {
    const quiet = { from: '12:00', to: '13:00' }
    expect(dueFollowUps(alert([escalate(15, 'slack://a/b/c')], quiet), state(), minutesAfter(20), 'UTC')).toEqual([])
    expect(dueFollowUps(alert([escalate(15, 'slack://a/b/c')], { ...quiet, allowEscalation: true }), state(), minutesAfter(20), 'UTC')).toHaveLength(1)
  })
})

describe('an alert with nothing to follow up', () => {
  it('has nothing due, as one made before actions did', () => {
    expect(dueFollowUps(alert([]), state(), minutesAfter(10_000), 'UTC')).toEqual([])
    expect(dueFollowUps({ ...alert([]), actions: undefined, notifyUrls: ['discord://1/a'] }, state(), minutesAfter(10_000), 'UTC')).toEqual([])
  })

  it('has nothing due for a monitor that is not known to have fired', () => {
    expect(dueFollowUps(alert([notify]), { lastFiredAt: null, lastNotifiedAt: null, escalationsSent: 0 }, minutesAfter(1000), 'UTC')).toEqual([])
  })
})
