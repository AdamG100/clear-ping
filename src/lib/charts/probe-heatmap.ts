/**
 * The maths behind the probe heatmap: readings folded into a fixed number of
 * time columns, the rows put worst first, and response times put on a scale
 * of five steps. Pure, so it is tested without a browser.
 */

/** What one square says: the readings of one probe in one stretch of time. */
export interface HeatCell {
  /** Mean response time in ms, or null when nothing was answered or measured. */
  latency: number | null
  /** Share of packets (or requests) lost, 0 to 100, or null with no readings. */
  loss: number | null
  /** How many readings are in it; 0 is an empty square. */
  samples: number
  /** The fastest and slowest reply in it, in ms, where the readings say. */
  min: number | null
  max: number | null
}

export interface HeatPoint {
  time: number
  latency: number | null
  loss: number | null
  samples: number
  min?: number | null
  max?: number | null
}

/** How many columns of squares fit a width: about 12px each, within what stays readable. */
export const MIN_COLUMNS = 48
export const MAX_COLUMNS = 96

export function columnCount(widthPx: number): number {
  if (!Number.isFinite(widthPx)) return MIN_COLUMNS
  return Math.max(MIN_COLUMNS, Math.min(MAX_COLUMNS, Math.floor(widthPx / 14)))
}

/** Fold readings into `columns` equal stretches of [start, end], weighting each by how many readings it holds. */
export function foldIntoColumns(points: readonly HeatPoint[], start: number, end: number, columns: number): HeatCell[] {
  const sums = Array.from({ length: columns }, () => ({
    latency: 0,
    latencySamples: 0,
    loss: 0,
    lossSamples: 0,
    samples: 0,
    min: null as number | null,
    max: null as number | null,
  }))
  const span = end - start
  if (span > 0 && columns > 0) {
    for (const point of points) {
      if (point.samples <= 0 || point.time < start || point.time > end) continue
      const index = Math.min(columns - 1, Math.floor(((point.time - start) / span) * columns))
      const sum = sums[index]
      sum.samples += point.samples
      if (point.latency !== null) {
        sum.latency += point.latency * point.samples
        sum.latencySamples += point.samples
        const low = point.min ?? point.latency
        const high = point.max ?? point.latency
        sum.min = sum.min === null ? low : Math.min(sum.min, low)
        sum.max = sum.max === null ? high : Math.max(sum.max, high)
      }
      if (point.loss !== null) {
        sum.loss += point.loss * point.samples
        sum.lossSamples += point.samples
      }
    }
  }
  return sums.map(sum => ({
    latency: sum.latencySamples > 0 ? sum.latency / sum.latencySamples : null,
    loss: sum.lossSamples > 0 ? sum.loss / sum.lossSamples : null,
    samples: sum.samples,
    min: sum.min,
    max: sum.max,
  }))
}

export interface HeatRowSummary {
  /** Mean loss over the period, 0 to 100. */
  loss: number
  /** Median response time in ms, or null when there is none. */
  median: number | null
}

/** Most loss first, then the slowest. A row with no figures goes last. */
export function worstFirst<T extends { summary: HeatRowSummary }>(rows: readonly T[]): T[] {
  return [...rows].sort(
    (a, b) =>
      b.summary.loss - a.summary.loss ||
      (b.summary.median ?? -1) - (a.summary.median ?? -1)
  )
}

/** The response times the five steps run between: the fastest square to the 95th percentile, so one spike does not flatten the rest. */
export function latencyBounds(cells: readonly HeatCell[]): { min: number; max: number } | null {
  const values = cells.flatMap(cell => (cell.latency === null ? [] : [cell.latency])).sort((a, b) => a - b)
  if (values.length === 0) return null
  const max = values[Math.min(values.length - 1, Math.floor(values.length * 0.95))]
  return { min: values[0], max: Math.max(max, values[0]) }
}

export const LATENCY_STEPS = 5

/**
 * Which of the five steps (0 lightest, 4 strongest) a response time falls on.
 * The steps are even on a log scale: 20 ms against 40 ms matters as much as
 * 200 ms against 400 ms, so nearby fast probes are not all one shade.
 */
export function latencyStep(latency: number, bounds: { min: number; max: number }): number {
  const low = Math.log(Math.max(bounds.min, 0.1))
  const range = Math.log(Math.max(bounds.max, 0.1)) - low
  if (range <= 0) return 0
  const share = (Math.log(Math.max(latency, 0.1)) - low) / range
  return Math.max(0, Math.min(LATENCY_STEPS - 1, Math.floor(share * LATENCY_STEPS)))
}

/** The usual time between one reading and the next, in ms: the median gap, or null with fewer than two readings. */
export function readingSpacing(times: readonly number[]): number | null {
  const sorted = [...times].sort((a, b) => a - b)
  const gaps: number[] = []
  for (let i = 1; i < sorted.length; i++) if (sorted[i] > sorted[i - 1]) gaps.push(sorted[i] - sorted[i - 1])
  if (gaps.length === 0) return null
  gaps.sort((a, b) => a - b)
  return gaps[Math.floor(gaps.length / 2)]
}

/** Never narrower than a reading: more columns than the period holds readings would leave every other one empty. */
export function columnsForReadings(columns: number, span: number, spacing: number | null): number {
  if (spacing === null || spacing <= 0) return columns
  return Math.max(12, Math.min(columns, Math.round(span / spacing)))
}
