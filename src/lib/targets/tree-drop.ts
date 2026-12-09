import { parentGroup } from './group-path'
import type { SidebarLayout } from './sidebar-layout'
import { applyMove, foldersOf, leavesOf, type Destination, type MoveRefusal, type TreeNode } from './tree-move'

/**
 * Where a row held in the air would land, from where the pointer is over the
 * rows of the tree. Pure: the rows are measured by the caller, so this holds
 * the rules and nothing about the page.
 */

export interface DropRow {
  kind: 'header' | 'leaf'
  /** A monitor row's monitor. */
  id?: string
  /** A header's own group (empty for the Ungrouped header at the top level), and a monitor row's group. */
  group: string
  top: number
  bottom: number
  /** A header whose group is open, so the first place inside it is shown just below. */
  open?: boolean
}

/** Where the dragged row stood before it was lifted, so the pointer over its own place can be told apart. */
export interface OwnPlace {
  top: number
  bottom: number
  /** Where its header ends: below that, a group's own place is the inside of it. */
  headerBottom: number
}

export type DropHint =
  | { kind: 'into'; folder: string; destination: Destination }
  | { kind: 'between'; destination: Destination; /** Where the line showing the place is drawn. */ line: number }
  | { kind: 'refused'; folder: string; reason: MoveRefusal }

/** The bands of a group's header: the top and bottom quarters are beside it, the middle is into it. */
const EDGE = 0.25

function pick(rows: DropRow[], y: number): DropRow | null {
  if (rows.length === 0) return null
  let nearest = rows[0]
  let nearestGap = Infinity
  for (const row of rows) {
    if (y >= row.top && y < row.bottom) return row
    const gap = y < row.top ? row.top - y : y - row.bottom
    if (gap < nearestGap) {
      nearest = row
      nearestGap = gap
    }
  }
  return nearest
}

export function dropHint(layout: SidebarLayout, node: TreeNode, rows: DropRow[], y: number, own?: OwnPlace): DropHint | null {
  if (own && y >= own.top && y < own.bottom) {
    return node.kind === 'group' && y >= own.headerBottom ? { kind: 'refused', folder: node.path, reason: 'inside-itself' } : null
  }
  const row = pick(rows, y)
  if (!row) return null

  const self = (list: string[]) => list.filter(each => each !== (node.kind === 'group' ? node.path : node.id))
  const folders = (parent: string) => self(node.kind === 'group' ? foldersOf(layout, parent) : [])
  const leaves = (parent: string) => self(node.kind === 'monitor' ? leavesOf(layout, parent) : [])
  const end = (parent: string) => (node.kind === 'group' ? folders(parent).length : leaves(parent).length)

  const checked = (hint: DropHint): DropHint => {
    const destination = hint.kind === 'refused' ? null : hint.destination
    if (!destination) return hint
    const result = applyMove(layout, node, destination)
    if (!result.ok) return { kind: 'refused', folder: destination.parent, reason: result.reason }
    return hint
  }
  const into = (folder: string, index = end(folder)): DropHint => checked({ kind: 'into', folder, destination: { parent: folder, index } })

  if (row.kind === 'leaf') {
    if (node.kind === 'group') return into(row.group)
    const upper = y < (row.top + row.bottom) / 2
    const at = leaves(row.group).indexOf(row.id ?? '')
    return checked({
      kind: 'between',
      destination: { parent: row.group, index: Math.max(0, at) + (upper ? 0 : 1) },
      line: upper ? row.top : row.bottom,
    })
  }

  if (!row.group) return into('')

  const height = row.bottom - row.top
  const fraction = height > 0 ? (y - row.top) / height : 0.5
  const parent = parentGroup(row.group)
  if (fraction >= EDGE && fraction <= 1 - EDGE) return into(row.group)

  const before = fraction < EDGE
  if (!before && row.open) return checked({ kind: 'between', destination: { parent: row.group, index: 0 }, line: row.bottom })
  const index = node.kind === 'group' ? folders(parent).indexOf(row.group) + (before ? 0 : 1) : 0
  return checked({ kind: 'between', destination: { parent, index }, line: before ? row.top : row.bottom })
}
