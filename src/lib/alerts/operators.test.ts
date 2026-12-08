import { describe, expect, it } from 'vitest'
import type { AlertOperator } from '@/types/alert-rules'
import type { ProbeResult } from '@/types/probe'
import { describeCondition } from './delivery'
import { FRESH_PROBE_STATE, observedValue, operatorOf, pastThreshold, stepProbe, type ProbeRules } from './rules'

const reading = (fields: Partial<ProbeResult> = {}): ProbeResult => ({
  targetId: 't',
  timestamp: new Date(0),
  latency: 20,
  packetLoss: 0,
  success: true,
  ...fields,
})

describe('operators', () => {
  it.each<[AlertOperator, number, number, boolean]>([
    ['gt', 6, 5, true], ['gt', 5, 5, false],
    ['gte', 5, 5, true], ['gte', 4, 5, false],
    ['lt', 4, 5, true], ['lt', 5, 5, false],
    ['lte', 5, 5, true], ['lte', 6, 5, false],
    ['eq', 5, 5, true], ['eq', 6, 5, false],
    ['neq', 6, 5, true], ['neq', 5, 5, false],
  ])('%s: %s against %s is %s', (operator, value, threshold, expected) => {
    expect(pastThreshold('latency', value, threshold, operator)).toBe(expected)
  })

  it('keeps the side an alert saved before operators was a problem on', () => {
    // Saved with no operator: loss and latency are bad above, the days left on a certificate or domain below.
    expect(operatorOf({ metric: 'packetLoss' })).toBe('gt')
    expect(operatorOf({ metric: 'latency' })).toBe('gt')
    expect(operatorOf({ metric: 'certExpiry' })).toBe('lt')
    expect(operatorOf({ metric: 'domainExpiry' })).toBe('lt')
    expect(pastThreshold('certExpiry', 13, 14)).toBe(true)
    expect(pastThreshold('certExpiry', 14, 14)).toBe(false)
    expect(pastThreshold('packetLoss', 5, 5)).toBe(false)
  })

  it('reads an alert with no operator in its old words, and one with an operator in the new', () => {
    expect(describeCondition({ metric: 'latency', threshold: 200 })).toBe('Latency above 200 ms')
    expect(describeCondition({ metric: 'certExpiry', threshold: 14 })).toBe('Certificate expires within 14 days')
    expect(describeCondition({ metric: 'latency', threshold: 200, operator: 'gte' })).toBe('Latency at or above 200 ms')
    expect(describeCondition({ metric: 'httpStatus', threshold: 500, operator: 'gte' })).toBe('HTTP status at or above 500')
    expect(describeCondition({ metric: 'httpStatus', threshold: 200, operator: 'neq' })).toBe('HTTP status is not 200')
  })

  it('judges a condition with an operator, and one without as it always did', () => {
    const judge = (operator: AlertOperator | undefined, latency: number) => {
      const rules: ProbeRules = { conditions: [{ metric: 'latency', threshold: 200, ...(operator ? { operator } : {}) }], combine: 'any', readings: 1 }
      return stepProbe(rules, FRESH_PROBE_STATE, reading({ latency }), 0, 60_000).state.inBreach
    }
    expect(judge(undefined, 200)).toBe(false)
    expect(judge(undefined, 201)).toBe(true)
    expect(judge('gte', 200)).toBe(true)
    expect(judge('lt', 100)).toBe(true)
    expect(judge('lt', 300)).toBe(false)
  })

  it('clears a condition with an operator on its clear threshold', () => {
    const rules: ProbeRules = { conditions: [{ metric: 'latency', threshold: 200, clearThreshold: 150, operator: 'gte' }], combine: 'any', readings: 1 }
    let state = stepProbe(rules, FRESH_PROBE_STATE, reading({ latency: 250 }), 0, 60_000).state
    expect(state.inBreach).toBe(true)
    state = stepProbe(rules, state, reading({ latency: 170 }), 60_000, 60_000).state
    expect(state.inBreach).toBe(true)
    state = stepProbe(rules, state, reading({ latency: 100 }), 120_000, 60_000).state
    expect(state.inBreach).toBe(false)
  })
})

describe('the metrics a reading carries', () => {
  it('reads the HTTP status, and nothing for a reading that has none', () => {
    expect(observedValue({ metric: 'httpStatus' }, reading({ details: { statusCode: 503 } }))).toBe(503)
    expect(observedValue({ metric: 'httpStatus' }, reading())).toBeNull()
  })

  it('reads the players of a game server', () => {
    expect(observedValue({ metric: 'players' }, reading({ details: { gameServer: { players: 12 } } }))).toBe(12)
    expect(observedValue({ metric: 'players' }, reading())).toBeNull()
  })

  it('reads a cron job that missed a run, and nothing for what is not a cron job', () => {
    expect(observedValue({ metric: 'cronMissed' }, reading({ success: false, details: { heartbeat: { event: 'missed' } } }))).toBe(1)
    expect(observedValue({ metric: 'cronMissed' }, reading({ details: { heartbeat: { event: 'ping' } } }))).toBe(0)
    expect(observedValue({ metric: 'cronMissed' }, reading())).toBeNull()
  })

  it('fires on an HTTP error, holds on a reading with no status, and fires on a missed run', () => {
    const http: ProbeRules = { conditions: [{ metric: 'httpStatus', threshold: 500, operator: 'gte' }], combine: 'any', readings: 2 }
    let state = stepProbe(http, FRESH_PROBE_STATE, reading({ details: { statusCode: 502 } }), 0, 60_000).state
    state = stepProbe(http, state, reading({ details: { statusCode: 503 } }), 60_000, 60_000).state
    expect(state.inBreach).toBe(true)
    // A reading with no status (a timeout) is no evidence that it is over.
    expect(stepProbe(http, state, reading({ success: false }), 120_000, 60_000).state.inBreach).toBe(true)

    const cron: ProbeRules = { conditions: [{ metric: 'cronMissed', threshold: 0 }], combine: 'any', readings: 1 }
    expect(stepProbe(cron, FRESH_PROBE_STATE, reading({ success: false, details: { heartbeat: { event: 'missed' } } }), 0, 60_000).state.inBreach).toBe(true)
    expect(stepProbe(cron, FRESH_PROBE_STATE, reading({ details: { heartbeat: { event: 'ping' } } }), 0, 60_000).state.inBreach).toBe(false)
  })
})
