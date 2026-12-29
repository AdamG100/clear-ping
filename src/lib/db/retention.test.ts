import { describe, expect, it } from 'vitest'
import { historyDays, retention } from './retention'

const kept = (readings?: string, summaries?: string) => {
  const found = retention({ CLEARPING_RETENTION_DAYS: readings, CLEARPING_SUMMARY_DAYS: summaries })
  return [found.readings, found.summaries, historyDays(found)]
}

describe('how long readings are kept', () => {
  it('is 90 days, and no summaries, unless told otherwise', () => {
    expect(kept()).toEqual([90, undefined, 90])
    expect(kept('30', '')).toEqual([30, undefined, 30])
    expect(kept('0')).toEqual([null, undefined, null])
  })

  it('reaches further back with summaries', () => {
    expect(kept('30', '1825')).toEqual([30, 1825, 1825])
    expect(kept(undefined, '0')).toEqual([90, null, null])
  })

  it('has nothing to summarise when the readings are kept as long', () => {
    expect(kept('365', '90')).toEqual([365, undefined, 365])
    expect(kept('0', '1825')).toEqual([null, undefined, null])
  })

  it('deletes nothing over a slip in a setting', () => {
    expect(kept('ninety')).toEqual([null, undefined, null])
    expect(kept('90', 'forever')).toEqual([90, null, null])
  })
})
