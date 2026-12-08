import type { AlertMetric } from '@/types/probe'

/**
 * How a value is dragged on its slider. A scale with stops lets the track walk
 * a list of values (so 1 to 50 ms takes half the track and 20 ms is easy to
 * hit) while the number field next to it still takes any value.
 */
export interface SliderScale {
  min: number
  max: number
  step: number
  /** Values the thumb moves between, in order, when the track is not even. */
  stops?: number[]
}

const range = (from: number, to: number, step: number) => Array.from({ length: Math.floor((to - from) / step) + 1 }, (_, at) => from + at * step)

const LATENCY_STOPS = [...range(1, 50, 1), 55, 60, 70, 80, 90, 100, 120, 150, 200, 250, 300, 400, 500, 600, 800, 1000]
const JITTER_STOPS = [...range(0, 30, 1), ...range(35, 50, 5), ...range(60, 200, 10)]

export const METRIC_SCALES: Record<AlertMetric, SliderScale> = {
  latency: { min: 1, max: 1000, step: 1, stops: LATENCY_STOPS },
  jitter: { min: 0, max: 200, step: 1, stops: JITTER_STOPS },
  packetLoss: { min: 0, max: 100, step: 1 },
  certExpiry: { min: 0, max: 90, step: 1 },
  domainExpiry: { min: 0, max: 365, step: 1 },
  httpStatus: { min: 100, max: 599, step: 1 },
  players: { min: 0, max: 100, step: 1 },
  unreachable: { min: 0, max: 1, step: 1 },
  cronMissed: { min: 0, max: 1, step: 1 },
}

/** Where a value sits on the slider: its position along the stops, or the value itself on an even track. A value past either end pins there. */
export function positionOf(scale: SliderScale, value: number): number {
  const { stops } = scale
  if (!stops) return Math.min(scale.max, Math.max(scale.min, value))
  let nearest = 0
  stops.forEach((stop, at) => {
    if (Math.abs(stop - value) < Math.abs(stops[nearest] - value)) nearest = at
  })
  return nearest
}

/** The value a slider position stands for. */
export function valueAt(scale: SliderScale, position: number): number {
  const { stops } = scale
  if (!stops) return position
  return stops[Math.min(stops.length - 1, Math.max(0, Math.round(position)))]
}

/** The slider's own bounds: positions along the stops, or the range of the values. */
export function trackOf(scale: SliderScale): { min: number; max: number; step: number } {
  return scale.stops ? { min: 0, max: scale.stops.length - 1, step: 1 } : { min: scale.min, max: scale.max, step: scale.step }
}
