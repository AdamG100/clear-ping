import { describe, expect, it } from 'vitest'
import type { Target } from '@/types/probe'
import { buildSidebarLayout } from './sidebar-layout'
import { dropHint, type DropRow } from './tree-drop'

const target = (id: string, group: string, sortOrder: number) => ({ id, group, sortOrder }) as Target
const layout = buildSidebarLayout(
  [target('mail', 'Office', 0), target('web', 'Office', 1), target('nas', 'Home', 0), target('loose', '', 0)],
  [
    { groupName: 'Office', sortOrder: 0 },
    { groupName: 'Home', sortOrder: 1 },
  ]
)

// Office header 0-40, mail 40-80, web 80-120, Home header 120-160, nas 160-200, Ungrouped header 200-240, loose 240-280.
const rows: DropRow[] = [
  { kind: 'header', group: 'Office', top: 0, bottom: 40, open: true },
  { kind: 'leaf', group: 'Office', id: 'mail', top: 40, bottom: 80 },
  { kind: 'leaf', group: 'Office', id: 'web', top: 80, bottom: 120 },
  { kind: 'header', group: 'Home', top: 120, bottom: 160, open: false },
  { kind: 'leaf', group: 'Home', id: 'nas', top: 160, bottom: 200 },
  { kind: 'header', group: '', top: 200, bottom: 240, open: true },
  { kind: 'leaf', group: '', id: 'loose', top: 240, bottom: 280 },
]

describe('dropping a monitor', () => {
  const node = { kind: 'monitor', id: 'nas' } as const

  it('goes into a group when held over the middle of its header', () => {
    expect(dropHint(layout, node, rows, 20)).toEqual({ kind: 'into', folder: 'Office', destination: { parent: 'Office', index: 2 } })
  })

  it('goes between rows by which half it is over', () => {
    expect(dropHint(layout, node, rows, 85)).toMatchObject({ kind: 'between', destination: { parent: 'Office', index: 1 }, line: 80 })
    expect(dropHint(layout, node, rows, 115)).toMatchObject({ kind: 'between', destination: { parent: 'Office', index: 2 }, line: 120 })
  })

  it('goes first in an open group when held over the bottom of its header', () => {
    expect(dropHint(layout, node, rows, 38)).toMatchObject({ kind: 'between', destination: { parent: 'Office', index: 0 } })
  })

  it('leaves its own place alone', () => {
    expect(dropHint(layout, node, rows, 180, { top: 160, bottom: 200, headerBottom: 200 })).toBeNull()
  })

  it('goes to the top level over the Ungrouped header', () => {
    expect(dropHint(layout, node, rows, 220)).toMatchObject({ kind: 'into', folder: '', destination: { parent: '', index: 1 } })
  })
})

describe('dropping a group', () => {
  const node = { kind: 'group', path: 'Home' } as const

  it('goes into the group held over, at the end of its groups', () => {
    expect(dropHint(layout, node, rows, 20)).toEqual({ kind: 'into', folder: 'Office', destination: { parent: 'Office', index: 0 } })
    expect(dropHint(layout, node, rows, 60)).toMatchObject({ kind: 'into', folder: 'Office' })
  })

  it('goes beside a group when held over the edge of its header', () => {
    expect(dropHint(layout, node, rows, 2)).toMatchObject({ kind: 'between', destination: { parent: '', index: 0 }, line: 0 })
  })

  it('is refused over the inside of itself', () => {
    expect(dropHint(layout, node, rows, 180, { top: 120, bottom: 200, headerBottom: 160 })).toEqual({ kind: 'refused', folder: 'Home', reason: 'inside-itself' })
    expect(dropHint(layout, node, rows, 140, { top: 120, bottom: 200, headerBottom: 160 })).toBeNull()
  })

  it('is refused where a group of its name is already', () => {
    const clash = buildSidebarLayout([target('a', 'Office/Home', 0), target('nas', 'Home', 0)], [])
    expect(dropHint(clash, node, rows, 20)).toEqual({ kind: 'refused', folder: 'Office', reason: 'name-clash' })
  })
})
