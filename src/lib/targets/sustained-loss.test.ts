import { describe, expect, it } from 'vitest'
import { describeMinorityLoss, isDegraded, LOSS_READINGS_IN_A_ROW, sustainedLoss, type LossReading } from './sustained-loss'

let clock = 0
/** Readings of one probe and family, oldest first: a loss figure each, or null for no reply. */
function line(probe: string, losses: (number | null)[], family: number | null = null): LossReading[] {
  return losses.map(loss => ({ probe, family, timestamp: ++clock, packetLoss: loss ?? 100, success: loss !== null }))
}

describe('sustained loss', () => {
  it('counts three readings in a row', () => {
    expect(LOSS_READINGS_IN_A_ROW).toBe(3)
  })

  it('does not count one probe that is flapping', () => {
    expect(sustainedLoss(line('here', [0, 40, 0]))).toEqual({ losing: 0, reporting: 1 })
    expect(sustainedLoss(line('here', [40, 40, 0]))).toEqual({ losing: 0, reporting: 1 })
    expect(sustainedLoss(line('here', [40, 40]))).toEqual({ losing: 0, reporting: 1 })
  })

  it('counts loss above the noise floor that lasts', () => {
    expect(sustainedLoss(line('here', [0, 40, 12, 30]))).toEqual({ losing: 1, reporting: 1 })
    expect(sustainedLoss(line('here', [1, 1, 1]))).toEqual({ losing: 0, reporting: 1 })
  })

  it('counts readings with no reply as lost', () => {
    expect(sustainedLoss(line('here', [null, 20, null]))).toEqual({ losing: 1, reporting: 1 })
  })

  it('is degraded for 1 of 1 and 2 of 2, not for 1 of 3', () => {
    const bad = (probe: string) => line(probe, [30, 30, 30])
    const fine = (probe: string) => line(probe, [0, 0, 0])
    expect(isDegraded(sustainedLoss(bad('a')))).toBe(true)
    expect(isDegraded(sustainedLoss([...bad('a'), ...bad('b')]))).toBe(true)
    expect(isDegraded(sustainedLoss([...bad('a'), ...fine('b'), ...fine('c')]))).toBe(false)
    expect(isDegraded(sustainedLoss([...bad('a'), ...bad('b'), ...fine('c')]))).toBe(true)
    expect(isDegraded(sustainedLoss([...bad('a'), ...fine('b')]))).toBe(false)
  })

  it('judges a dual-stack probe by each family on its own', () => {
    const mixed = [...line('here', [30, 30, 30], 6), ...line('here', [0, 0, 0], 4)]
    expect(sustainedLoss(mixed)).toEqual({ losing: 1, reporting: 1 })
    // Loss that alternates between the families is not three in a row on either.
    const alternating = [...line('here', [30, 0, 30], 6), ...line('here', [0, 30, 0], 4)]
    expect(sustainedLoss(alternating)).toEqual({ losing: 0, reporting: 1 })
  })

  it('ignores readings from before families were kept once they are', () => {
    const readings = [...line('here', [50, 50, 50], null), ...line('here', [0, 0, 0], 4), ...line('here', [0, 0, 0], 6)]
    expect(sustainedLoss(readings)).toEqual({ losing: 0, reporting: 1 })
  })

  it('has nothing to say with no readings', () => {
    expect(sustainedLoss([])).toEqual({ losing: 0, reporting: 0 })
    expect(isDegraded({ losing: 0, reporting: 0 })).toBe(false)
    expect(isDegraded(undefined)).toBe(false)
  })

  it('says so quietly when only some probes lose packets', () => {
    expect(describeMinorityLoss({ losing: 1, reporting: 3 })).toBe('Losing packets from 1 of 3 probes')
    expect(describeMinorityLoss({ losing: 2, reporting: 3 })).toBeNull()
    expect(describeMinorityLoss({ losing: 0, reporting: 3 })).toBeNull()
  })
})
