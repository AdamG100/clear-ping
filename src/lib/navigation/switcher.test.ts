import { describe, expect, it } from 'vitest'
import { arrangeSwitcher, flatten, MOST_PER_SECTION, stepThrough, type SwitcherItem } from './switcher'

const item = (key: string, label: string, extra: Partial<SwitcherItem> = {}): SwitcherItem => ({
  key,
  kind: key.split(':')[0] as SwitcherItem['kind'],
  label,
  ...extra,
})

const items = [
  item('page:overview', 'Overview'),
  item('page:monitors', 'Monitors'),
  item('page:routing', 'Routing', { off: 'Routing is off', disabled: true }),
  item('monitor:1', 'Cloudflare', { detail: '1.1.1.1' }),
  item('monitor:2', 'Google', { detail: '8.8.8.8' }),
  item('group:Home', 'Home'),
  item('action:create-monitor', 'Create monitor'),
  item('action:theme', 'Toggle theme'),
]

describe('quick switcher', () => {
  it('opens on the recent places, then the pages, then the actions', () => {
    const sections = arrangeSwitcher(items, '', ['monitor:2', 'page:monitors', 'monitor:gone'])
    expect(sections.map(section => section.heading)).toEqual(['Recent', 'Pages', 'Actions'])
    expect(sections[0].items.map(each => each.key)).toEqual(['monitor:2', 'page:monitors'])
    // A page already under Recent is not listed twice.
    expect(sections[1].items.map(each => each.key)).toEqual(['page:overview', 'page:routing'])
  })

  it('has no Recent heading when there is nothing recent', () => {
    expect(arrangeSwitcher(items, '  ', []).map(section => section.heading)).toEqual(['Pages', 'Actions'])
  })

  it('finds monitors by name or address', () => {
    expect(flatten(arrangeSwitcher(items, 'goo', [])).map(each => each.key)).toEqual(['monitor:2'])
    expect(flatten(arrangeSwitcher(items, '1.1.1', [])).map(each => each.key)).toEqual(['monitor:1'])
  })

  it('orders the sections by their best match', () => {
    const sections = arrangeSwitcher(items, 'monitor', [])
    expect(sections[0].heading).toBe('Pages')
    // A page outranks a monitor that matches about as well.
    const near = arrangeSwitcher([item('monitor:r', 'Router'), item('page:routing', 'Routing')], 'rout', [])
    expect(near.map(section => section.heading)).toEqual(['Pages', 'Monitors'])
    expect(sections.map(section => section.heading)).toContain('Actions')
  })

  it('finds nothing for nonsense', () => {
    expect(arrangeSwitcher(items, 'qqzzqq', [])).toEqual([])
  })

  it('does not list more than a few of a kind', () => {
    const many = Array.from({ length: 40 }, (_, index) => item(`monitor:${index}`, `Server ${index}`))
    expect(arrangeSwitcher(many, 'server', [])[0].items).toHaveLength(MOST_PER_SECTION)
  })

  it('steps past what cannot be opened, and wraps', () => {
    const list = [item('page:a', 'A'), item('page:b', 'B', { disabled: true }), item('page:c', 'C')]
    expect(stepThrough(list, 0, 1)).toBe(2)
    expect(stepThrough(list, 2, 1)).toBe(0)
    expect(stepThrough(list, 0, -1)).toBe(2)
    expect(stepThrough([item('page:x', 'X', { disabled: true })], 0, 1)).toBe(-1)
    expect(stepThrough([], -1, 1)).toBe(-1)
  })
})
