import { describe, expect, it } from 'vitest'
import type { Target } from '@/types/probe'
import { buildSidebarLayout } from './sidebar-layout'
import {
  applyArrangement,
  applyMove,
  arrangementOf,
  foldersOf,
  keyDestination,
  leavesOf,
  moveAnnouncement,
  type TreeNode,
} from './tree-move'

const target = (id: string, group: string, sortOrder: number) => ({ id, group, sortOrder }) as Target

// Top level: Office (Servers (mail, web), Printers (p1), desk), Home (nas), and loose.
const targets = [
  target('mail', 'Office/Servers', 0),
  target('web', 'Office/Servers', 1),
  target('p1', 'Office/Printers', 0),
  target('desk', 'Office', 0),
  target('nas', 'Home', 0),
  target('loose', '', 0),
]
const layout = () =>
  buildSidebarLayout(
    targets,
    [
      { groupName: 'Office', sortOrder: 0 },
      { groupName: 'Home', sortOrder: 1 },
      { groupName: 'Office/Servers', sortOrder: 0 },
      { groupName: 'Office/Printers', sortOrder: 1 },
    ],
    ['Empty']
  )

const monitor = (id: string): TreeNode => ({ kind: 'monitor', id })
const group = (path: string): TreeNode => ({ kind: 'group', path })

describe('moving a monitor', () => {
  it('reorders it within its group', () => {
    const result = applyMove(layout(), monitor('web'), { parent: 'Office/Servers', index: 0 })
    expect(result.ok && leavesOf(result.layout, 'Office/Servers')).toEqual(['web', 'mail'])
  })

  it('moves it into another group at the position given', () => {
    const result = applyMove(layout(), monitor('nas'), { parent: 'Office/Servers', index: 1 })
    if (!result.ok) throw new Error('refused')
    expect(leavesOf(result.layout, 'Office/Servers')).toEqual(['mail', 'nas', 'web'])
    expect(leavesOf(result.layout, 'Home')).toEqual([])
    expect(result.placement).toEqual({ parent: 'Office/Servers', index: 1, count: 3 })
  })

  it('takes it out to the top level', () => {
    const result = applyMove(layout(), monitor('mail'), { parent: '', index: 0 })
    if (!result.ok) throw new Error('refused')
    expect(leavesOf(result.layout, '')).toEqual(['mail', 'loose'])
  })

  it('refuses a group that does not exist', () => {
    expect(applyMove(layout(), monitor('mail'), { parent: 'Nowhere', index: 0 })).toMatchObject({ ok: false, reason: 'missing' })
  })

  it('leaves the layout as it is when nothing changes', () => {
    const before = layout()
    const result = applyMove(before, monitor('mail'), { parent: 'Office/Servers', index: 0 })
    expect(result).toMatchObject({ ok: true, changed: false })
    expect(result.ok && result.layout).toBe(before)
  })
})

describe('moving a group', () => {
  it('reorders it among its siblings', () => {
    const result = applyMove(layout(), group('Home'), { parent: '', index: 0 })
    if (!result.ok) throw new Error('refused')
    expect(foldersOf(result.layout, '')).toEqual(['Home', 'Office', 'Empty'])
  })

  it('nests it inside another, with everything in it', () => {
    const result = applyMove(layout(), group('Office'), { parent: 'Home', index: 0 })
    if (!result.ok) throw new Error('refused')
    expect(result.node).toEqual(group('Home/Office'))
    expect(foldersOf(result.layout, '')).toEqual(['Home', 'Empty'])
    expect(foldersOf(result.layout, 'Home')).toEqual(['Home/Office'])
    expect(foldersOf(result.layout, 'Home/Office')).toEqual(['Home/Office/Servers', 'Home/Office/Printers'])
    expect(leavesOf(result.layout, 'Home/Office/Servers')).toEqual(['mail', 'web'])
    expect(leavesOf(result.layout, 'Home/Office')).toEqual(['desk'])
    expect(result.layout.items['Office/Servers']).toBeUndefined()
    expect(result.layout.children['Office']).toBeUndefined()
  })

  it('takes a nested group out to the top level at a position', () => {
    const result = applyMove(layout(), group('Office/Servers'), { parent: '', index: 1 })
    if (!result.ok) throw new Error('refused')
    expect(foldersOf(result.layout, '')).toEqual(['Office', 'Servers', 'Home', 'Empty'])
    expect(foldersOf(result.layout, 'Office')).toEqual(['Office/Printers'])
    expect(leavesOf(result.layout, 'Servers')).toEqual(['mail', 'web'])
  })

  it('empties the list of a group it was the last in', () => {
    const result = applyMove(layout(), group('Office/Printers'), { parent: 'Home', index: 0 })
    const again = result.ok && applyMove(result.layout, group('Office/Servers'), { parent: 'Home', index: 1 })
    if (!again || !again.ok) throw new Error('refused')
    expect(again.layout.children['Office']).toBeUndefined()
  })

  it('refuses to go into itself or what is inside it', () => {
    expect(applyMove(layout(), group('Office'), { parent: 'Office', index: 0 })).toMatchObject({ ok: false, reason: 'inside-itself' })
    expect(applyMove(layout(), group('Office'), { parent: 'Office/Servers', index: 0 })).toMatchObject({ ok: false, reason: 'inside-itself' })
  })

  it('does not take a group for another with the same start to its name', () => {
    const result = applyMove(layout(), group('Home'), { parent: 'Office', index: 0 })
    expect(result.ok).toBe(true)
  })

  it('refuses a name already there', () => {
    const clash = buildSidebarLayout([...targets, target('x', 'Home/Servers', 0)], [], [])
    const result = applyMove(clash, group('Office/Servers'), { parent: 'Home', index: 0 })
    expect(result).toMatchObject({ ok: false, reason: 'name-clash', name: 'Servers' })
  })
})

describe('the keys', () => {
  it('moves up and down in a level, and stops at the ends', () => {
    expect(keyDestination(layout(), monitor('web'), 'up')).toEqual({ parent: 'Office/Servers', index: 0 })
    expect(keyDestination(layout(), monitor('mail'), 'up')).toBeNull()
    expect(keyDestination(layout(), group('Office'), 'down')).toEqual({ parent: '', index: 1 })
    expect(keyDestination(layout(), monitor('web'), 'down')).toBeNull()
  })

  it('takes a group out to just after its folder', () => {
    expect(keyDestination(layout(), group('Office/Servers'), 'out')).toEqual({ parent: '', index: 1 })
    expect(keyDestination(layout(), group('Home'), 'out')).toBeNull()
    expect(keyDestination(layout(), monitor('mail'), 'out')).toEqual({ parent: 'Office', index: 0 })
  })

  it('takes a group into the one above it, at its end', () => {
    expect(keyDestination(layout(), group('Home'), 'in')).toEqual({ parent: 'Office', index: 2 })
    expect(keyDestination(layout(), group('Office'), 'in')).toBeNull()
    expect(keyDestination(layout(), monitor('desk'), 'in')).toEqual({ parent: 'Office/Printers', index: 1 })
  })

  it('says where a move went', () => {
    const dest = keyDestination(layout(), group('Home'), 'in')!
    const result = applyMove(layout(), group('Home'), dest)
    if (!result.ok) throw new Error('refused')
    expect(moveAnnouncement('Home', result)).toBe('Moved Home into Office, position 3 of 3')
    const out = applyMove(layout(), monitor('mail'), { parent: '', index: 0 })
    expect(out.ok && moveAnnouncement('Mail relay', out)).toBe('Moved Mail relay to the top level, position 1 of 2')
  })
})

describe('what is saved', () => {
  it('names the group move and the order of the level it landed in', () => {
    const before = layout()
    const result = applyMove(before, group('Home'), { parent: 'Office', index: 0 })
    if (!result.ok) throw new Error('refused')
    expect(arrangementOf(before, group('Home'), result)).toEqual({
      groupMove: { from: 'Home', to: 'Office/Home' },
      groupOrders: [
        { groupName: 'Office/Home', sortOrder: 0 },
        { groupName: 'Office/Servers', sortOrder: 1 },
        { groupName: 'Office/Printers', sortOrder: 2 },
      ],
      monitorOrders: [],
    })
  })

  it('renumbers both groups a monitor moved between, and gives the one that moved its group', () => {
    const before = layout()
    const result = applyMove(before, monitor('mail'), { parent: 'Home', index: 0 })
    if (!result.ok) throw new Error('refused')
    expect(arrangementOf(before, monitor('mail'), result)).toEqual({
      movedMonitor: { id: 'mail', group: 'Home' },
      groupOrders: [],
      monitorOrders: [
        { id: 'web', sortOrder: 0 },
        { id: 'mail', sortOrder: 0, group: 'Home' },
        { id: 'nas', sortOrder: 1 },
      ],
    })
  })

  it('has no group move for a reorder', () => {
    const before = layout()
    const result = applyMove(before, group('Home'), { parent: '', index: 0 })
    if (!result.ok) throw new Error('refused')
    const saved = arrangementOf(before, group('Home'), result)
    expect(saved.groupMove).toBeUndefined()
    expect(saved.groupOrders.map(order => order.groupName)).toEqual(['Home', 'Office', 'Empty'])
  })

  it('edits the dashboard data as the server will', () => {
    const before = layout()
    const result = applyMove(before, group('Office'), { parent: 'Home', index: 0 })
    if (!result.ok) throw new Error('refused')
    const data = applyArrangement(
      {
        targets,
        groups: ['Office', 'Office/Servers', 'Office/Printers', 'Home', 'Empty'],
        groupOrders: [
          { groupName: 'Office', sortOrder: 0 },
          { groupName: 'Office/Servers', sortOrder: 0 },
        ],
      },
      arrangementOf(before, group('Office'), result)
    )
    expect(data.targets.find(each => each.id === 'mail')?.group).toBe('Home/Office/Servers')
    expect(data.targets.find(each => each.id === 'nas')?.group).toBe('Home')
    expect(data.groups).toContain('Home/Office/Printers')
    expect(data.groups).not.toContain('Office')
    const orders = Object.fromEntries(data.groupOrders.map(order => [order.groupName, order.sortOrder]))
    expect(orders['Home/Office']).toBe(0)
    expect(orders['Home/Office/Servers']).toBe(0)
    expect(orders['Office']).toBeUndefined()

    // The rebuilt layout is the one the drop produced.
    const rebuilt = buildSidebarLayout(data.targets, data.groupOrders, data.groups)
    expect(foldersOf(rebuilt, 'Home')).toEqual(['Home/Office'])
    expect(leavesOf(rebuilt, 'Home/Office/Servers')).toEqual(['mail', 'web'])
  })
})
