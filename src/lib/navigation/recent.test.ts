import { describe, expect, it } from 'vitest'
import { parseRecent, pushRecent, RECENT_LIMIT } from './recent'

describe('recent places', () => {
  it('puts the newest first and does not repeat', () => {
    expect(pushRecent(['b', 'a'], 'a')).toEqual(['a', 'b'])
    expect(pushRecent([], 'a')).toEqual(['a'])
  })

  it('keeps only the last few', () => {
    let list: string[] = []
    for (let i = 0; i < 20; i++) list = pushRecent(list, `monitor:${i}`)
    expect(list).toHaveLength(RECENT_LIMIT)
    expect(list[0]).toBe('monitor:19')
  })

  it('reads what was stored, and nothing else', () => {
    expect(parseRecent('["a","b","a"]')).toEqual(['a', 'b'])
    expect(parseRecent('{"a":1}')).toEqual([])
    expect(parseRecent('[1,"",null,"x"]')).toEqual(['x'])
    expect(parseRecent('not json')).toEqual([])
    expect(parseRecent(null)).toEqual([])
  })
})
