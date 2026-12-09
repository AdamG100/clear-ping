import { describe, expect, it } from 'vitest'
import { columnCount, columnsForReadings, readingSpacing, foldIntoColumns, latencyBounds, latencyStep, worstFirst } from './probe-heatmap'

describe('foldIntoColumns', () => {
  it('weights readings by how many are in them and leaves gaps empty', () => {
    const cells = foldIntoColumns(
      [
        { time: 0, latency: 10, loss: 0, samples: 1 },
        { time: 10, latency: 40, loss: 10, samples: 3 },
        { time: 90, latency: 5, loss: 0, samples: 2 },
      ],
      0,
      100,
      4
    )
    expect(cells).toHaveLength(4)
    expect(cells[0].latency).toBeCloseTo(32.5)
    expect(cells[0].loss).toBeCloseTo(7.5)
    expect(cells[0].samples).toBe(4)
    expect(cells[1]).toEqual({ latency: null, loss: null, samples: 0, min: null, max: null })
    expect(cells[0]).toMatchObject({ min: 10, max: 40 })
    expect(cells[3].latency).toBe(5)
  })

  it('ignores readings outside the period or without samples', () => {
    const cells = foldIntoColumns([{ time: 500, latency: 1, loss: 0, samples: 1 }, { time: 5, latency: 1, loss: 0, samples: 0 }], 0, 100, 2)
    expect(cells.every(cell => cell.samples === 0)).toBe(true)
  })
})

describe('worstFirst', () => {
  it('puts the most loss first, then the slowest', () => {
    const rows = [
      { id: 'a', summary: { loss: 0, median: 20 } },
      { id: 'b', summary: { loss: 5, median: 10 } },
      { id: 'c', summary: { loss: 0, median: 90 } },
    ]
    expect(worstFirst(rows).map(row => row.id)).toEqual(['b', 'c', 'a'])
  })
})

describe('latency scale', () => {
  it('runs from the fastest to the 95th percentile in five steps', () => {
    const cells = [10, 20, 30, 40, 50].map(latency => ({ latency, loss: 0, samples: 1, min: null, max: null }))
    const bounds = latencyBounds(cells)!
    expect(bounds.min).toBe(10)
    expect(latencyStep(10, bounds)).toBe(0)
    expect(latencyStep(bounds.max, bounds)).toBe(4)
    expect(latencyStep(1000, bounds)).toBe(4)
  })

  it('spreads fast response times on a log scale', () => {
    const bounds = { min: 20, max: 500 }
    expect(latencyStep(60, bounds)).toBeGreaterThan(latencyStep(25, bounds))
    expect(latencyStep(110, bounds)).toBeGreaterThan(latencyStep(60, bounds))
  })

  it('has no bounds without readings and one step when all are equal', () => {
    expect(latencyBounds([{ latency: null, loss: null, samples: 0, min: null, max: null }])).toBeNull()
    expect(latencyStep(5, { min: 5, max: 5 })).toBe(0)
  })
})

describe('columnCount', () => {
  it('stays between 48 and 96', () => {
    expect(columnCount(100)).toBe(48)
    expect(columnCount(800)).toBe(57)
    expect(columnCount(5000)).toBe(96)
  })
})

describe('columns for readings', () => {
  it('uses the median gap, and keeps columns no narrower than a reading', () => {
    expect(readingSpacing([0, 300, 600, 900, 5000])).toBe(300)
    expect(readingSpacing([5])).toBeNull()
    expect(columnsForReadings(72, 3600_000, 300_000)).toBe(12)
    expect(columnsForReadings(72, 3600_000, 30_000)).toBe(72)
    expect(columnsForReadings(72, 3600_000, null)).toBe(72)
  })
})
