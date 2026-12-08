import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Target } from '@/types/probe'

const runProbes = vi.fn()
vi.mock('../probe-agents/client', () => ({ runProbes }))
vi.mock('../db/database', () => ({
  createTarget: vi.fn(),
  getAllTargets: vi.fn(),
  setResolvedAddress: vi.fn(),
  storeMeasurement: vi.fn(),
}))
vi.mock('../scheduler', () => ({ getScheduler: () => ({ noteProbed: vi.fn() }) }))
vi.mock('./store', () => ({ recordPairRound: vi.fn() }))

const { probeNow, forgetDomainLookups, NotMeasuredError, TooSoonError } = await import('./actions')

const target = (probeType: Target['probeType']): Target => ({
  id: `t-${probeType}`,
  name: probeType,
  host: 'example.com',
  probeType,
  interval: 43_200,
  status: 'active',
} as Target)

const answer = { targetId: 't', timestamp: new Date(), latency: null, packetLoss: 0, jitter: null, success: true, probe: 'local' }

describe('measuring now', () => {
  beforeEach(() => {
    runProbes.mockReset()
    runProbes.mockResolvedValue([answer])
    forgetDomainLookups()
  })

  it('does not measure a cron job, which is heard', async () => {
    await expect(probeNow(target('heartbeat'))).rejects.toBeInstanceOf(NotMeasuredError)
    expect(runProbes).not.toHaveBeenCalled()
  })

  it('looks a domain up once a minute at most, however it is asked', async () => {
    await probeNow(target('domainExpiry'))
    await expect(probeNow(target('domainExpiry'))).rejects.toBeInstanceOf(TooSoonError)
    expect(runProbes).toHaveBeenCalledTimes(1)
  })

  it('keeps the minute to the domain that was looked up', async () => {
    await probeNow(target('domainExpiry'))
    await probeNow({ ...target('domainExpiry'), id: 'another' })
    expect(runProbes).toHaveBeenCalledTimes(2)
  })

  it('does not hold back the other kinds', async () => {
    await probeNow(target('ssl'))
    await probeNow(target('ssl'))
    expect(runProbes).toHaveBeenCalledTimes(2)
  })
})
