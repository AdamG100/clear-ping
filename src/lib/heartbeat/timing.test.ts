import { describe, expect, it } from 'vitest'
import { deadlineAt, formatDuration, missedEvery, missedMessage, missIsDue } from './timing'

const MINUTE = 60_000
const clock = (overrides: Partial<Parameters<typeof missIsDue>[0]> = {}) => ({
  now: 0,
  heardAt: 0,
  missedAt: null,
  period: 3600,
  grace: 300,
  ...overrides,
})

describe('the deadline', () => {
  it('is the period and the grace after the last ping', () => {
    expect(deadlineAt(1_000, 3600, 300)).toBe(1_000 + 3900 * 1000)
  })
})

describe('missIsDue', () => {
  it('is not while the ping is on time, and not within the grace', () => {
    expect(missIsDue(clock({ now: 59 * MINUTE }))).toBe(false)
    expect(missIsDue(clock({ now: 60 * MINUTE }))).toBe(false)
    expect(missIsDue(clock({ now: 65 * MINUTE }))).toBe(false)
  })

  it('is the moment the grace is over', () => {
    expect(missIsDue(clock({ now: 65 * MINUTE + 1 }))).toBe(true)
  })

  it('is not said again straight away, and is as often as a run was due', () => {
    const missedAt = 66 * MINUTE
    expect(missIsDue(clock({ now: 67 * MINUTE, missedAt }))).toBe(false)
    expect(missIsDue(clock({ now: 66 * MINUTE + 59 * MINUTE, missedAt }))).toBe(false)
    expect(missIsDue(clock({ now: 66 * MINUTE + 60 * MINUTE, missedAt }))).toBe(true)
  })

  it('says a fresh miss after a ping, even if one was noted before it', () => {
    // Heard at 120 minutes, a miss was noted at 66: that one is for the run before.
    expect(missIsDue(clock({ heardAt: 120 * MINUTE, now: 186 * MINUTE, missedAt: 66 * MINUTE }))).toBe(true)
  })

  it('has no grace to wait out when there is none', () => {
    expect(missIsDue(clock({ grace: 0, now: 60 * MINUTE + 1 }))).toBe(true)
  })
})

describe('missedEvery', () => {
  it('follows the period within a minute and an hour', () => {
    expect(missedEvery(60)).toBe(60)
    expect(missedEvery(30)).toBe(60)
    expect(missedEvery(1800)).toBe(1800)
    expect(missedEvery(7 * 86_400)).toBe(3600)
  })
})

describe('formatDuration', () => {
  it('reads out a length of time', () => {
    expect(formatDuration(45)).toBe('45 seconds')
    expect(formatDuration(1)).toBe('1 second')
    expect(formatDuration(300)).toBe('5 minutes')
    expect(formatDuration(3900)).toBe('1 hour 5 minutes')
    expect(formatDuration(7200)).toBe('2 hours')
    expect(formatDuration(2 * 86_400 + 3600)).toBe('2 days 1 hour')
  })
})

describe('missedMessage', () => {
  it('says how long it has been silent and what was expected', () => {
    expect(missedMessage({ now: 65 * MINUTE, heardAt: 0, period: 3600, grace: 300 }, true)).toBe(
      'No ping for 1 hour 5 minutes (expected every 1 hour, with 5 minutes to spare)'
    )
  })

  it('says so when it has never been heard', () => {
    expect(missedMessage({ now: 10 * MINUTE, heardAt: 0, period: 300, grace: 60 }, false)).toBe(
      'No ping yet, 10 minutes since the monitor was set up (expected every 5 minutes, with 1 minute to spare)'
    )
  })
})
