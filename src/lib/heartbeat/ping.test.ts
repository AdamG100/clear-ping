import { beforeEach, describe, expect, it, vi } from 'vitest'

const record = vi.fn(async () => true)
const note = vi.fn(async () => undefined)
const TOKEN = `hb_${'a'.repeat(43)}`
const OTHER = `hb_${'b'.repeat(43)}`
let found: Record<string, unknown> | null = null

vi.mock('./store', () => ({
  HEARTBEAT_TOKEN_PREFIX: 'hb_',
  findHeartbeatByToken: vi.fn(async (presented: string) => (found && presented === found.token ? found : null)),
  noteHeartbeat: (...args: unknown[]) => (note as (...a: unknown[]) => unknown)(...args),
}))
vi.mock('../scheduler', () => ({ getScheduler: () => ({ recordHeartbeat: record }) }))

const { receivePing, looksLikeToken } = await import('./ping')

const NOW = Date.UTC(2026, 0, 5, 12, 0, 0)

beforeEach(() => {
  record.mockClear()
  note.mockClear()
  found = { targetId: 't1', token: TOKEN, active: true, probeType: 'heartbeat', lastPingAt: null, lastStartAt: null, lastMissAt: null }
})

describe('looksLikeToken', () => {
  it('takes the shape of a token and nothing else', () => {
    expect(looksLikeToken(TOKEN)).toBe(true)
    expect(looksLikeToken('hb_short')).toBe(false)
    expect(looksLikeToken(`x_${'a'.repeat(43)}`)).toBe(false)
    expect(looksLikeToken(`${TOKEN}extra`)).toBe(false)
  })
})

describe('receivePing', () => {
  it('records an up reading for a ping with the right token', async () => {
    const answer = await receivePing(TOKEN, 'ping', '192.0.2.10', NOW)
    expect(answer.status).toBe(200)
    expect(record).toHaveBeenCalledTimes(1)
    expect(record.mock.calls[0] as unknown[]).toMatchObject(['t1', { success: true, latency: null, packetLoss: 0 }])
  })

  it('records a down reading, at once, for a failure', async () => {
    await receivePing(TOKEN, 'fail', '192.0.2.10', NOW)
    expect(record.mock.calls[0] as unknown[]).toMatchObject(['t1', { success: false, packetLoss: 100, errorMessage: 'The job reported that it failed' }])
  })

  it('times a run from its start to its end', async () => {
    found!.lastStartAt = NOW - 4000
    await receivePing(TOKEN, 'ping', '192.0.2.10', NOW)
    expect(record.mock.calls[0] as unknown[]).toMatchObject(['t1', { details: { heartbeat: { event: 'ping', runMs: 4000 } } }])
  })

  it('only notes a start, and records no reading for it', async () => {
    const answer = await receivePing(TOKEN, 'start', '192.0.2.10', NOW)
    expect(answer.status).toBe(200)
    expect(record).not.toHaveBeenCalled()
    expect(note).toHaveBeenCalledWith('t1', { startAt: NOW })
  })

  it('answers a paused monitor and keeps no reading', async () => {
    found!.active = false
    const answer = await receivePing(TOKEN, 'ping', '192.0.2.10', NOW)
    expect(answer.status).toBe(200)
    expect(record).not.toHaveBeenCalled()
  })

  it('gives the same answer for a token that is wrong as for one that does not look like one', async () => {
    const unknown = await receivePing(OTHER, 'ping', '192.0.2.11', NOW)
    const malformed = await receivePing('nope', 'ping', '192.0.2.11', NOW)
    expect(unknown).toEqual({ status: 404, body: 'Not found' })
    expect(malformed).toEqual(unknown)
    expect(record).not.toHaveBeenCalled()
  })

  it('does not take a token that belongs to another kind of monitor', async () => {
    found!.probeType = 'ping'
    expect((await receivePing(TOKEN, 'ping', '192.0.2.12', NOW)).status).toBe(404)
  })

  it('slows an address that keeps guessing', async () => {
    let last = 404
    for (let guess = 0; guess < 40; guess++) last = (await receivePing(OTHER, 'ping', '192.0.2.99', NOW)).status
    expect(last).toBe(429)
    // Another address is not held back by it.
    expect((await receivePing(OTHER, 'ping', '192.0.2.98', NOW)).status).toBe(404)
  })

  it('limits one monitor to its own number of pings a minute', async () => {
    let last = 200
    for (let ping = 0; ping < 70; ping++) last = (await receivePing(TOKEN, 'ping', '192.0.2.10', NOW)).status
    expect(last).toBe(429)
  })
})
