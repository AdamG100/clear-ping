import { describe, expect, it } from 'vitest'
import { METRIC_SCALES, positionOf, trackOf, valueAt } from '@/lib/alerts/slider-scales'

describe('slider scales', () => {
  it('makes every millisecond up to 50 reachable on the latency slider', () => {
    const scale = METRIC_SCALES.latency
    for (const ms of [1, 20, 50]) expect(valueAt(scale, positionOf(scale, ms))).toBe(ms)
    // 1 to 50 ms takes about half the track.
    expect(positionOf(scale, 50) / trackOf(scale).max).toBeGreaterThan(0.45)
  })
  it('pins a typed value past the end to the end', () => {
    const scale = METRIC_SCALES.latency
    expect(valueAt(scale, positionOf(scale, 5000))).toBe(1000)
    expect(positionOf(METRIC_SCALES.certExpiry, 400)).toBe(90)
    expect(positionOf(METRIC_SCALES.certExpiry, -3)).toBe(0)
  })
  it('puts a value between stops on the nearest one', () => {
    expect(valueAt(METRIC_SCALES.latency, positionOf(METRIC_SCALES.latency, 205))).toBe(200)
  })
  it('uses the value itself on an even track', () => {
    expect(trackOf(METRIC_SCALES.certExpiry)).toEqual({ min: 0, max: 90, step: 1 })
    expect(valueAt(METRIC_SCALES.certExpiry, 2)).toBe(2)
  })
})
