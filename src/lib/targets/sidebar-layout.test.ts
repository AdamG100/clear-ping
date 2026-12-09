import { describe, expect, it } from 'vitest'
import type { Target } from '@/types/probe'
import {
  UNGROUPED,
  buildSidebarLayout,
  groupsInOrder,
  subgroups,
  targetsWithin,
  wholeGroups,
  type SidebarLayout,
} from './sidebar-layout'

function target(id: string, group: string | undefined, sortOrder: number): Target {
  return {
    id,
    name: id,
    host: `${id}.example`,
    probeType: 'ping',
    interval: 300,
    status: 'active',
    group,
    sortOrder,
    createdAt: new Date(0),
    updatedAt: new Date(0),
  }
}

/** Home holds a target and two groups; one of those holds a group of its own. */
const nested: SidebarLayout = {
  groups: ['Home', 'Web'],
  children: { Home: ['Home/Network', 'Home/Lab'], 'Home/Network': ['Home/Network/Switches'] },
  items: {
    Home: ['door'],
    'Home/Network': ['router'],
    'Home/Network/Switches': ['sw1', 'sw2'],
    'Home/Lab': ['pi'],
    Web: ['x'],
  },
}

describe('buildSidebarLayout', () => {
  it('groups targets, orders them by sortOrder and files the groupless under Ungrouped', () => {
    const built = buildSidebarLayout(
      [target('b', 'DNS', 1), target('loose', undefined, 0), target('a', 'DNS', 0), target('empty', '', 1)],
      []
    )
    expect(built.items).toEqual({ DNS: ['a', 'b'], [UNGROUPED]: ['loose', 'empty'] })
    expect(built.children).toEqual({})
  })

  it('follows the saved group order, then the alphabet, with Ungrouped last', () => {
    const built = buildSidebarLayout(
      [target('1', 'Zed', 0), target('2', undefined, 0), target('3', 'Alpha', 0), target('4', 'Pinned', 0)],
      [{ groupName: 'Pinned', sortOrder: 0 }]
    )
    expect(built.groups).toEqual(['Pinned', 'Alpha', 'Zed', UNGROUPED])
  })

  it('nests a group inside another by its path', () => {
    const built = buildSidebarLayout(
      [target('sw', 'Home/Network/Switches', 0), target('router', 'Home/Network', 0), target('x', 'Web', 0)],
      []
    )
    expect(built.groups).toEqual(['Home', 'Web'])
    expect(built.children).toEqual({ Home: ['Home/Network'], 'Home/Network': ['Home/Network/Switches'] })
    // Home has nothing of its own, and exists because of what is inside it.
    expect(built.items).toEqual({
      Home: [],
      'Home/Network': ['router'],
      'Home/Network/Switches': ['sw'],
      Web: ['x'],
    })
  })

  it('reads every spelling of a path as the one group', () => {
    const built = buildSidebarLayout([target('a', 'Home / Lab', 0), target('b', 'Home/Lab', 1)], [])
    expect(built.items['Home/Lab']).toEqual(['a', 'b'])
  })

  it('orders the groups inside a group among themselves', () => {
    const built = buildSidebarLayout(
      [target('1', 'Home/Alpha', 0), target('2', 'Home/Zed', 0), target('3', 'Home/Mid', 0)],
      [{ groupName: 'Home/Zed', sortOrder: 0 }]
    )
    expect(built.children.Home).toEqual(['Home/Zed', 'Home/Alpha', 'Home/Mid'])
  })
})

describe('reading the tree', () => {
  it('lists the groups inside a group, and the top level for none', () => {
    expect(subgroups(nested, '')).toEqual(['Home', 'Web'])
    expect(subgroups(nested, 'Home')).toEqual(['Home/Network', 'Home/Lab'])
    expect(subgroups(nested, 'Web')).toEqual([])
  })

  it('lists every group in the order the sidebar shows them', () => {
    expect(groupsInOrder(nested)).toEqual(['Home', 'Home/Network', 'Home/Network/Switches', 'Home/Lab', 'Web'])
  })

  it('gathers a group’s targets with those of the groups inside it', () => {
    expect(targetsWithin(nested, 'Home')).toEqual(['door', 'router', 'sw1', 'sw2', 'pi'])
    expect(targetsWithin(nested, 'Home/Network')).toEqual(['router', 'sw1', 'sw2'])
    expect(targetsWithin(nested, 'Web')).toEqual(['x'])
    expect(targetsWithin(nested, 'Nowhere')).toEqual([])
  })
})

describe('wholeGroups', () => {
  const none = new Set<string>()

  it('counts a group once everything in it, and in the groups inside it, is ticked', () => {
    const ticked = new Set(['router', 'sw1', 'sw2'])
    expect(wholeGroups(nested, ticked, none)).toEqual(['Home/Network', 'Home/Network/Switches'])
    expect(wholeGroups(nested, new Set([...ticked, 'door', 'pi']), none)).toEqual([
      'Home',
      'Home/Network',
      'Home/Network/Switches',
      'Home/Lab',
    ])
  })

  it('leaves out a group with a target in it left unticked', () => {
    expect(wholeGroups(nested, new Set(['router', 'sw1']), none)).toEqual([])
  })

  it('counts a group with nothing in it only when it is ticked itself', () => {
    const empty = buildSidebarLayout([target('a', 'Home', 0)], [], ['Home/Spare', 'Old'])
    expect(wholeGroups(empty, new Set(['a']), none)).toEqual([])
    expect(wholeGroups(empty, new Set(['a']), new Set(['Home/Spare']))).toEqual(['Home', 'Home/Spare'])
    expect(wholeGroups(empty, none, new Set(['Old']))).toEqual(['Old'])
  })

  it('never counts the catch-all group for targets without one', () => {
    const loose = buildSidebarLayout([target('a', undefined, 0)], [])
    expect(wholeGroups(loose, new Set(['a']), new Set([UNGROUPED]))).toEqual([])
  })
})

describe('groups with nothing in them', () => {
  it('lays out a group that holds no target, and the groups it sits inside', () => {
    const built = buildSidebarLayout([target('a', 'DNS', 0)], [], ['DNS', 'Home/Network/Switches', 'Spare'])
    expect(built.groups).toEqual(['DNS', 'Home', 'Spare'])
    expect(built.children).toEqual({ Home: ['Home/Network'], 'Home/Network': ['Home/Network/Switches'] })
    expect(built.items).toEqual({ DNS: ['a'], Home: [], 'Home/Network': [], 'Home/Network/Switches': [], Spare: [] })
    expect(targetsWithin(built, 'Home')).toEqual([])
  })

  it('places an empty group among its neighbours by its saved position', () => {
    const built = buildSidebarLayout([target('a', 'DNS', 0)], [{ groupName: 'Spare', sortOrder: 0 }, { groupName: 'DNS', sortOrder: 1 }], ['Spare'])
    expect(built.groups).toEqual(['Spare', 'DNS'])
  })

  it('leaves them out when it is not told which groups there are', () => {
    expect(buildSidebarLayout([target('a', 'DNS', 0)], []).groups).toEqual(['DNS'])
  })
})
