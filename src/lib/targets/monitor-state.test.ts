import { describe, expect, it } from 'vitest'
import { countFailing, countStates, describeTrouble, formatInterval, matchesMonitorFilter, monitorState, relativeTime, runText, stateWord } from './monitor-state'

const live = { status: 'active' as const }

describe('monitor state', () => {
  it('reads where a monitor stands', () => {
    expect(monitorState({ ...live, isOnline: true, sustainedLoss: { losing: 0, reporting: 1 } })).toBe('up')
    expect(monitorState({ ...live, isOnline: true, sustainedLoss: { losing: 1, reporting: 1 } })).toBe('degraded')
    expect(monitorState({ ...live, isOnline: true, sustainedLoss: { losing: 1, reporting: 3 } })).toBe('up')
    expect(monitorState({ ...live, isOnline: false })).toBe('down')
    expect(monitorState({ ...live })).toBe('pending')
    expect(monitorState({ ...live, isOnline: false, neverAnswered: true })).toBe('pending')
    expect(monitorState({ ...live, isOnline: false, onHold: 'its probe agent is down' })).toBe('hold')
    expect(monitorState({ status: 'paused', isOnline: false })).toBe('paused')
  })

  it('words a state by what was checked', () => {
    const up = { ...live, isOnline: true }
    const down = { ...live, isOnline: false }
    expect(stateWord({ ...up, probeType: 'ping' })).toBeNull()
    expect(stateWord({ ...up, probeType: 'domainExpiry', expiry: { daysLeft: 214 } })).toBe('Registered')
    expect(stateWord({ ...down, probeType: 'domainExpiry', expiry: { daysLeft: -3 } })).toBe('Expired')
    expect(stateWord({ ...down, probeType: 'domainExpiry', expiry: { unregistered: true } })).toBe('Unregistered')
    expect(stateWord({ ...up, probeType: 'ssl', expiry: { daysLeft: 60 } })).toBe('Valid')
    expect(stateWord({ ...down, probeType: 'ssl', expiry: { daysLeft: 60 } })).toBe('Invalid')
    // No certificate was read: the server did not answer.
    expect(stateWord({ ...down, probeType: 'ssl' })).toBeNull()
    expect(stateWord({ ...up, probeType: 'heartbeat' })).toBe('On time')
    expect(stateWord({ ...down, probeType: 'heartbeat', lastRun: { event: 'missed' } })).toBe('Missed')
    expect(stateWord({ ...down, probeType: 'heartbeat', lastRun: { event: 'fail' } })).toBe('Failed')
    expect(stateWord({ status: 'paused', isOnline: true, probeType: 'ssl' })).toBeNull()
  })

  it('says how long a run took, only for a job that was timed', () => {
    expect(runText({ event: 'ping', runMs: 125_000 })).toBe('Took 2m')
    expect(runText({ event: 'ping', runMs: 40 })).toBe('Took 1s')
    expect(runText({ event: 'ping' })).toBe('Not timed')
    expect(runText({ event: 'missed' })).toBe('—')
  })

  it('filters', () => {
    expect(matchesMonitorFilter('down', 'failing')).toBe(true)
    expect(matchesMonitorFilter('degraded', 'failing')).toBe(true)
    expect(matchesMonitorFilter('up', 'failing')).toBe(false)
    expect(matchesMonitorFilter('up', 'up')).toBe(true)
    expect(matchesMonitorFilter('paused', 'paused')).toBe(true)
    expect(matchesMonitorFilter('pending', 'all')).toBe(true)
  })

  it('counts and describes trouble', () => {
    const targets = [
      { ...live, isOnline: true, sustainedLoss: { losing: 0, reporting: 1 } },
      { ...live, isOnline: false },
      { ...live, isOnline: true, sustainedLoss: { losing: 2, reporting: 2 } },
      { status: 'paused' as const },
    ]
    expect(countFailing(targets)).toBe(2)
    const counts = countStates(targets)
    expect(counts).toMatchObject({ up: 1, down: 1, degraded: 1, paused: 1 })
    expect(describeTrouble(counts)).toBe('1 down, 1 degraded')
    expect(describeTrouble(countStates([{ ...live, isOnline: true }]))).toBeNull()
  })

  it('words intervals and ages', () => {
    expect(formatInterval(30)).toBe('30s')
    expect(formatInterval(300)).toBe('5m')
    expect(formatInterval(7200)).toBe('2h')
    expect(formatInterval(0)).toBe('—')
    expect(relativeTime(undefined)).toBe('—')
    expect(relativeTime(1000, 1000)).toBe('just now')
    expect(relativeTime(0, 90_000)).toBe('1m ago')
    expect(relativeTime(0, 3 * 3600_000)).toBe('3h ago')
  })
})
