import fs from 'node:fs'
import { describe, expect, it } from 'vitest'
import { isUsableToken, reviveResults, reviveTrace } from './protocol'

const hop = { hop: 1, address: '192.0.2.1', hostname: 'gw.example.net', rtts: [1.2, 1.4], sent: 3 }
const trace = { id: 'a', targetId: 't', timestamp: '2026-10-20T09:05:07.000Z', trigger: 'manual', address: '192.0.2.9', hops: [hop, { hop: 2, address: null, rtts: [], sent: 3 }], reached: false }
const result = { targetId: 't', timestamp: '2026-10-20T09:05:07.000Z', success: true, latency: 12.5, packetLoss: 0, jitter: null }

describe('a trace from a probe agent', () => {
  it('is taken as it was sent, with its date made a date', () => {
    expect(reviveTrace(trace)).toEqual({ ...trace, timestamp: new Date(trace.timestamp) })
    // Cut short with a reason, and with nothing traced.
    expect(reviveTrace({ ...trace, hops: [], errorMessage: 'x'.repeat(5000) })?.errorMessage).toHaveLength(1000)
  })

  it('is refused when a hop is not what a hop is', () => {
    for (const wrong of [
      { ...hop, hop: '<script>alert(1)</script>' },
      { ...hop, sent: '3' },
      { ...hop, rtts: ['1.2'] },
      { ...hop, rtts: null },
      { ...hop, address: { toString: 'x' } },
      { ...hop, hostname: 'x'.repeat(300) },
      null,
    ]) {
      expect(reviveTrace({ ...trace, hops: [wrong] }), JSON.stringify(wrong)?.slice(0, 80)).toBeNull()
    }
    expect(reviveTrace({ ...trace, hops: Array(256).fill(hop) })).toBeNull()
  })

  it('keeps nothing the dashboard did not ask for', () => {
    expect(reviveTrace({ ...trace, alertId: 'an-alert', extra: 'x' })).not.toHaveProperty('alertId')
  })
})

describe('readings from a probe agent', () => {
  it('are taken as they were sent', () => {
    expect(reviveResults({ results: [{ ...result, details: { statusCode: 200 } }] })).toEqual([{ ...result, details: { statusCode: 200 }, timestamp: new Date(result.timestamp) }])
  })

  it('are refused when a figure is not a number, and a long reason is cut', () => {
    expect(reviveResults({ results: [{ ...result, latency: '12' }] })).toBeNull()
    expect(reviveResults({ results: [{ ...result, packetLoss: {} }] })).toBeNull()
    expect(reviveResults({ results: [{ ...result, success: false, errorMessage: 'x'.repeat(5000) }] })?.[0].errorMessage).toHaveLength(1000)
  })
})

describe('the token a probe agent starts with', () => {
  it('is never what an example has in its place', () => {
    expect(isUsableToken('cpa_' + 'a'.repeat(43))).toBe(true)
    expect(isUsableToken('')).toBe(false)
    expect(isUsableToken('cpa_paste_the_token_from_clearping_here')).toBe(false)

    const example = fs.readFileSync('compose.probe-agent.example.yaml', 'utf8')
    const given = /^\s+CLEARPING_PROBE_AGENT_TOKEN:\s*"?([^"\n]*)"?\s*$/m.exec(example)
    expect(given).not.toBeNull()
    expect(isUsableToken(given![1].trim())).toBe(false)
  })
})
