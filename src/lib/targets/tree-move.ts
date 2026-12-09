import type { GroupOrder, Target } from '@/types/probe'
import {
  groupLabel,
  groupName,
  isWithinGroup,
  joinGroupPath,
  normalizeGroupPath,
  parentGroup,
  rebaseGroupPath,
} from './group-path'
import { UNGROUPED, subgroups, type SidebarLayout } from './sidebar-layout'

/**
 * Moving a monitor or a group about the tree of groups, as pure functions of a
 * `SidebarLayout`: what dragging and the arrow keys on a row's grip do.
 *
 * In a group the groups inside it come first and its own monitors after, so
 * each is ordered among its own kind: a position is "the third group here" or
 * "the second monitor here". `parent` is a group's whole path, and an empty one
 * is the top level, whose monitors are the ones without a group.
 */

export type TreeNode = { kind: 'monitor'; id: string } | { kind: 'group'; path: string }

export interface Destination {
  /** The group it goes into; empty for the top level. */
  parent: string
  /** Among the others of its kind there, which are not counting the one that moves. */
  index: number
}

export type MoveRefusal = 'inside-itself' | 'name-clash' | 'missing'

export interface Placement {
  parent: string
  /** Counting its own kind, from 0. */
  index: number
  count: number
}

export type MoveResult =
  | {
      ok: true
      layout: SidebarLayout
      /** The node as it is called after the move: a group has a new path. */
      node: TreeNode
      placement: Placement
      /** Whether anything is different from before. */
      changed: boolean
    }
  | { ok: false; reason: MoveRefusal; /** The name that is already taken, for a clash. */ name?: string; parent: string }

export const nodeKey = (node: TreeNode) => (node.kind === 'monitor' ? `m:${node.id}` : `g:${node.path}`)

/** The groups directly inside `parent`, in order. */
export function foldersOf(layout: SidebarLayout, parent: string): string[] {
  return subgroups(layout, parent).filter(group => group !== UNGROUPED)
}

/** The monitors directly in `parent`, in order. */
export function leavesOf(layout: SidebarLayout, parent: string): string[] {
  return layout.items[parent || UNGROUPED] ?? []
}

const siblingsOf = (layout: SidebarLayout, parent: string, kind: TreeNode['kind']) =>
  kind === 'group' ? foldersOf(layout, parent) : leavesOf(layout, parent)

/** Where a node is now. */
export function placementOf(layout: SidebarLayout, node: TreeNode): Placement | null {
  if (node.kind === 'group') {
    const parent = parentGroup(node.path)
    const list = foldersOf(layout, parent)
    const index = list.indexOf(node.path)
    return index === -1 ? null : { parent, index, count: list.length }
  }
  for (const [group, ids] of Object.entries(layout.items)) {
    const index = ids.indexOf(node.id)
    if (index !== -1) return { parent: group === UNGROUPED ? '' : group, index, count: ids.length }
  }
  return null
}

function insertAt<T>(list: T[], value: T, index: number): T[] {
  const at = Math.max(0, Math.min(index, list.length))
  return [...list.slice(0, at), value, ...list.slice(at)]
}

/** Put `node` at `destination`. The layout is returned as it was, with `changed` false, where it is already there. */
export function applyMove(layout: SidebarLayout, node: TreeNode, destination: Destination): MoveResult {
  const here = placementOf(layout, node)
  if (!here) return { ok: false, reason: 'missing', parent: destination.parent }
  const parent = normalizeGroupPath(destination.parent)
  if (parent && !(parent in layout.items)) return { ok: false, reason: 'missing', parent }

  if (node.kind === 'monitor') {
    const others = leavesOf(layout, parent).filter(id => id !== node.id)
    const index = Math.max(0, Math.min(destination.index, others.length))
    const changed = here.parent !== parent || here.index !== index
    if (!changed) return { ok: true, layout, node, placement: { ...here, count: here.count }, changed: false }
    const items = { ...layout.items }
    const fromKey = here.parent || UNGROUPED
    items[fromKey] = (layout.items[fromKey] ?? []).filter(id => id !== node.id)
    items[parent || UNGROUPED] = insertAt(others, node.id, index)
    return { ok: true, layout: { ...layout, items }, node, placement: { parent, index, count: others.length + 1 }, changed: true }
  }

  const from = node.path
  if (parent === from || isWithinGroup(parent, from)) return { ok: false, reason: 'inside-itself', parent }
  const to = joinGroupPath(parent, groupName(from))
  if (to !== from && to in layout.items) return { ok: false, reason: 'name-clash', name: groupName(from), parent }

  const oldParent = parentGroup(from)
  const others = foldersOf(layout, parent).filter(group => group !== from)
  const index = Math.max(0, Math.min(destination.index, others.length))
  if (oldParent === parent && here.index === index) {
    return { ok: true, layout, node, placement: here, changed: false }
  }

  const rebase = (group: string) => rebaseGroupPath(group, from, to)
  const items: Record<string, string[]> = {}
  for (const [group, ids] of Object.entries(layout.items)) items[isWithinGroup(group, from) ? rebase(group) : group] = ids
  const children: Record<string, string[]> = {}
  for (const [group, list] of Object.entries(layout.children)) {
    children[isWithinGroup(group, from) ? rebase(group) : group] = list.map(rebase)
  }
  let groups = layout.groups

  // Out of the list it was in...
  if (oldParent) {
    const rest = (children[oldParent] ?? []).filter(group => group !== to && group !== from)
    if (rest.length > 0) children[oldParent] = rest
    else delete children[oldParent]
  } else {
    groups = groups.filter(group => group !== from)
  }
  // ...and into the one it goes to.
  const target = foldersOf({ ...layout, groups, children, items }, parent).filter(group => group !== to)
  const placed = insertAt(target, to, index)
  const kept = subgroups({ ...layout, groups, children, items }, parent).filter(group => group === UNGROUPED)
  if (parent) children[parent] = placed
  else groups = [...placed, ...kept]

  return {
    ok: true,
    layout: { groups, children, items },
    node: { kind: 'group', path: to },
    placement: { parent, index, count: placed.length },
    changed: true,
  }
}

// ─── The keys ───────────────────────────────────────────────────────────────

export type MoveKey = 'up' | 'down' | 'out' | 'in'

/**
 * Where a key on a node's grip would send it, or null where it cannot go.
 * Up and down are within its level, out is to the group it sits in (just after
 * that group, for a group), and in is into the group directly above it, at its end.
 */
export function keyDestination(layout: SidebarLayout, node: TreeNode, key: MoveKey): Destination | null {
  const here = placementOf(layout, node)
  if (!here) return null

  if (key === 'up') return here.index > 0 ? { parent: here.parent, index: here.index - 1 } : null
  if (key === 'down') return here.index < here.count - 1 ? { parent: here.parent, index: here.index + 1 } : null

  if (key === 'out') {
    if (!here.parent) return null
    if (node.kind === 'monitor') return { parent: parentGroup(here.parent), index: 0 }
    const grandparent = parentGroup(here.parent)
    return { parent: grandparent, index: foldersOf(layout, grandparent).indexOf(here.parent) + 1 }
  }

  // In: the group directly above. For a group it is the one before it; for a
  // monitor, the last of the groups listed above the monitors.
  const folders = foldersOf(layout, here.parent)
  const above = node.kind === 'group' ? folders[here.index - 1] : folders.at(-1)
  if (!above) return null
  return { parent: above, index: siblingsOf(layout, above, node.kind).length }
}

/** What a screen reader hears after a move: where it went, and its place there. */
export function moveAnnouncement(name: string, result: Extract<MoveResult, { ok: true }>): string {
  const { parent, index, count } = result.placement
  const where = parent ? `into ${groupLabel(parent)}` : 'to the top level'
  return `Moved ${name} ${where}, position ${index + 1} of ${count}`
}

// ─── What is saved ──────────────────────────────────────────────────────────

/** What one drop changes, in the paths as they are after it. */
export interface Arrangement {
  /** A group that moved: everything under it goes too. */
  groupMove?: { from: string; to: string }
  /** A monitor that moved to another group; empty for none. */
  movedMonitor?: { id: string; group: string }
  /** The order of the groups of the level it landed in. */
  groupOrders: GroupOrder[]
  /** The order of the monitors of the groups it left and landed in, the one that moved with its new group. */
  monitorOrders: { id: string; sortOrder: number; group?: string }[]
}

/** The change `result` makes, to be saved. `before` is where the node was. */
export function arrangementOf(before: SidebarLayout, node: TreeNode, result: Extract<MoveResult, { ok: true }>): Arrangement {
  const { layout, placement } = result
  if (node.kind === 'group') {
    const to = result.node.kind === 'group' ? result.node.path : node.path
    return {
      groupMove: to !== node.path ? { from: node.path, to } : undefined,
      groupOrders: foldersOf(layout, placement.parent).map((groupPath, sortOrder) => ({ groupName: groupPath, sortOrder })),
      monitorOrders: [],
    }
  }
  const from = placementOf(before, node)?.parent ?? ''
  const monitorOrders: Arrangement['monitorOrders'] = []
  const levels = from === placement.parent ? [placement.parent] : [from, placement.parent]
  for (const level of levels) {
    leavesOf(layout, level).forEach((id, sortOrder) => {
      monitorOrders.push(id === node.id && from !== placement.parent ? { id, sortOrder, group: level } : { id, sortOrder })
    })
  }
  return {
    movedMonitor: from !== placement.parent ? { id: node.id, group: placement.parent } : undefined,
    groupOrders: [],
    monitorOrders,
  }
}

/** The groups, orders and monitors as the dashboard holds them, which a drop edits before it is saved. */
export interface ArrangedData {
  targets: Target[]
  groups: string[]
  groupOrders: GroupOrder[]
}

/** The same edit the server makes, so the screen shows the result before the answer comes back. */
export function applyArrangement(data: ArrangedData, arrangement: Arrangement): ArrangedData {
  const move = arrangement.groupMove
  const rebase = (group: string) => (move ? rebaseGroupPath(group, move.from, move.to) : group)

  const orderByGroup = new Map<string, number>()
  for (const order of data.groupOrders) {
    // A saved position means nothing among other neighbours, so the one that moved loses it.
    if (move && order.groupName === move.from) continue
    orderByGroup.set(rebase(order.groupName), order.sortOrder)
  }
  for (const order of arrangement.groupOrders) orderByGroup.set(normalizeGroupPath(order.groupName), order.sortOrder)

  const placed = new Map(arrangement.monitorOrders.map(order => [order.id, order]))
  const targets = data.targets.map(target => {
    const order = placed.get(target.id)
    const group = target.group ? rebase(target.group) : target.group
    if (!order) return group === target.group ? target : { ...target, group }
    return { ...target, sortOrder: order.sortOrder, group: order.group === undefined ? group : order.group || undefined }
  })

  const groups = new Set(data.groups.map(rebase))
  const landed = arrangement.movedMonitor?.group
  if (landed) for (let path = landed; path; path = parentGroup(path)) groups.add(path)

  return {
    targets,
    groups: [...groups],
    groupOrders: [...orderByGroup].map(([groupName, sortOrder]) => ({ groupName, sortOrder })),
  }
}
