import { describe, expect, it } from 'vitest'
import type { BlacklistListResult, LatestMeasurement } from '@/types/probe'
import { summarizeBlacklists } from './summary'

const target = (id: string, status = 'active') => ({ id, name: `Check ${id}`, status }) as { id: string; name: string; status: 'active' }
const listed = (list: string, hits = 1): BlacklistListResult => ({
  list,
  state: 'listed',
  hits: Array.from({ length: hits }, (_, index) => ({ address: `192.0.2.${index + 1}`, codes: ['127.0.0.2'] })),
})
const read = (...results: BlacklistListResult[]) =>
  ({ details: { blacklist: { checked: results.length, results, addresses: 1 } } }) as unknown as Pick<LatestMeasurement, 'details'>

describe('summarizeBlacklists', () => {
  it('is nothing without running checks', () => {
    expect(summarizeBlacklists([], {}, false)).toBeNull()
    expect(summarizeBlacklists([target('a', 'paused')], {}, false)).toBeNull()
  })

  it('counts a check with no reading as not checked yet, not clean', () => {
    const summary = summarizeBlacklists([target('a'), target('b')], { b: read({ list: 'zen', state: 'clean' }) }, false)
    expect(summary).toMatchObject({ checks: 2, unchecked: 1, listed: [], notAnswering: 0, snds: null })
  })

  it('lists the checks that are listed, the most lists first, with their list names', () => {
    const summary = summarizeBlacklists(
      [target('a'), target('b'), target('c')],
      { a: read(listed('zen')), b: read(listed('zen'), listed('spamcop'), { list: 'barracuda', state: 'unanswered' }), c: read({ list: 'zen', state: 'clean' }) },
      false
    )
    expect(summary?.listed.map(each => each.targetId)).toEqual(['b', 'a'])
    expect(summary?.listed[0]).toMatchObject({ lists: 2 })
    expect(summary?.listed[0].listNames).toHaveLength(2)
    expect(summary?.notAnswering).toBe(1)
  })

  it('counts the lists that need a key as not answering, never as listed', () => {
    const waiting = (list: string): BlacklistListResult => ({ list, state: 'unanswered', why: 'Needs a Microsoft SNDS key', needsKey: true })
    const summary = summarizeBlacklists(
      [target('a'), target('b')],
      { a: read({ list: 'zen', state: 'clean' }, waiting('snds-red'), waiting('snds-yellow')), b: read(waiting('snds-red')) },
      false
    )
    expect(summary).toMatchObject({ checks: 2, unchecked: 0, notAnswering: 2, listed: [] })
  })

  it('counts the addresses on each SNDS list while a key is set', () => {
    const readings = { a: read(listed('snds-blocked', 2), listed('snds-yellow')) }
    expect(summarizeBlacklists([target('a')], readings, true)?.snds).toEqual({ blocked: 2, red: 0, yellow: 1 })
    expect(summarizeBlacklists([target('a')], readings, false)?.snds).toBeNull()
  })
})
