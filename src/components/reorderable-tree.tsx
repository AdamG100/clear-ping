'use client'

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from 'react'
import { AnimatePresence, motion, useReducedMotion, type Transition } from 'motion/react'
import { motionTokens } from '@/components/arc/lib/motion-tokens'
import { groupLabel, groupName } from '@/lib/targets/group-path'
import type { SidebarLayout } from '@/lib/targets/sidebar-layout'
import { dropHint, type DropHint, type DropRow, type OwnPlace } from '@/lib/targets/tree-drop'
import {
  applyMove,
  arrangementOf,
  foldersOf,
  keyDestination,
  leavesOf,
  moveAnnouncement,
  nodeKey,
  type Arrangement,
  type MoveKey,
  type MoveRefusal,
  type MoveResult,
  type TreeNode,
} from '@/lib/targets/tree-move'

/**
 * A tree of groups and the monitors in them, rearranged by dragging a grip or
 * with the arrow keys on it. Keep rows in place until the drop so the
 * insertion line and the saved move use the same positions.
 *
 * Within a group the groups inside it come first and its monitors after.
 */

/** Held over a collapsed group this long, it opens. */
const OPEN_AFTER_MS = 600
/** Distance from the scrolled area's top or bottom edge at which it starts to scroll. */
const SCROLL_EDGE_PX = 48
const MAX_SCROLL_PX_PER_FRAME = 14
const FOLD: Transition = { duration: motionTokens.duration.fast, ease: [...motionTokens.ease.standard] }

/** What goes on the button a row draws as its grip: spread it on a `<button type="button">`. */
export type TreeGrip = ButtonHTMLAttributes<HTMLButtonElement> & { 'data-tree-grip': string }

export type FolderDropState = 'into' | 'refused'

export interface FolderRender {
  path: string
  /** Its own name, without the groups it sits in. */
  name: string
  /** 0 at the top level. */
  depth: number
  collapsed: boolean
  /** Absent where nothing can be moved. */
  grip?: TreeGrip
  /** Something held over it would go into it, or is not allowed to. */
  dropState?: FolderDropState
}

export interface LeafRender {
  id: string
  /** The group it is in; empty for none. */
  group: string
  /** How many groups deep its row is indented: 0 at the top level with no Ungrouped header. */
  depth: number
  grip?: TreeGrip
}

export interface ReorderableTreeProps {
  /** The displayed order, including moves that are still saving. */
  layout: SidebarLayout
  onLayoutChange: (layout: SidebarLayout) => void
  /** Called once for each move that changed something. Resolves to false if it could not be saved; the move is then undone. */
  onMove: (arrangement: Arrangement) => Promise<boolean> | boolean | void
  /** A move that is not allowed, for a group that would be put where one of its name is. */
  onRefuse: (reason: MoveRefusal, name: string, parent: string) => void
  /** Told when a row is picked up and let go, so what is on screen is not replaced from under it. */
  onDraggingChange?: (dragging: boolean) => void
  collapsed: ReadonlySet<string>
  /** Open a group: for one held over while it is folded, or one a key moved something into. */
  onOpen: (group: string) => void
  /** No grips, nothing moves. */
  disabled?: boolean
  /** What a monitor is called, for what a screen reader is told. */
  nameOfMonitor: (id: string) => string
  renderFolder: (folder: FolderRender) => ReactNode
  renderLeaf: (leaf: LeafRender) => ReactNode
  /** What an open group with nothing in it shows. */
  renderEmpty?: (group: string, depth: number) => ReactNode
  /** The row above the monitors that are in no group: shown when there are groups to tell it apart from. */
  renderUngrouped?: (state: { dropState?: FolderDropState; dragging: boolean }) => ReactNode
  className?: string
}

interface DragSession {
  node: TreeNode
  element: HTMLElement
  start: SidebarLayout
  pointerY: number
  startY: number
  rootTop: number
  offset: number
  frame: number
  geometry?: { height: number; width: number; rows: DropRow[]; own: OwnPlace }
}

interface TreeApi {
  layout: SidebarLayout
  collapsed: ReadonlySet<string>
  disabled: boolean
  dragging: boolean
  movedKey: string | null
  hint: DropHint | null
  nameOfMonitor: (id: string) => string
  renderFolder: ReorderableTreeProps['renderFolder']
  renderLeaf: ReorderableTreeProps['renderLeaf']
  renderEmpty?: ReorderableTreeProps['renderEmpty']
  renderUngrouped?: ReorderableTreeProps['renderUngrouped']
  showUngrouped: boolean
  beginDrag: (node: TreeNode, element: HTMLElement, event: ReactPointerEvent<HTMLButtonElement>) => void
  keyMove: (node: TreeNode, key: MoveKey) => void
}

const TreeContext = createContext<TreeApi | null>(null)

function useTree(): TreeApi {
  const api = useContext(TreeContext)
  if (!api) throw new Error('A tree row outside its tree')
  return api
}

const KEY_FOR: Record<string, MoveKey | undefined> = { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'out', ArrowRight: 'in' }

export function ReorderableTree({
  layout,
  onLayoutChange,
  onMove,
  onRefuse,
  onDraggingChange,
  collapsed,
  onOpen,
  disabled = false,
  nameOfMonitor,
  renderFolder,
  renderLeaf,
  renderEmpty,
  renderUngrouped,
  className,
}: ReorderableTreeProps) {
  const rootRef = useRef<HTMLDivElement>(null)
  const [dragging, setDragging] = useState(false)
  const [hint, setHint] = useState<DropHint | null>(null)
  const lineRef = useRef<HTMLDivElement>(null)
  const [announcement, setAnnouncement] = useState('')
  const [movedKey, setMovedKey] = useState<string | null>(null)

  // The handlers run outside the render cycle and must see what is current.
  const latest = useRef({ layout, collapsed, onLayoutChange, onMove, onRefuse, onOpen, nameOfMonitor })
  useEffect(() => {
    latest.current = { layout, collapsed, onLayoutChange, onMove, onRefuse, onOpen, nameOfMonitor }
  }, [layout, collapsed, onLayoutChange, onMove, onRefuse, onOpen, nameOfMonitor])

  const session = useRef<DragSession | null>(null)
  const openTimer = useRef<{ group: string; timer: number } | null>(null)
  const stopListening = useRef<(() => void) | null>(null)

  const clearOpenTimer = useCallback(() => {
    if (openTimer.current) window.clearTimeout(openTimer.current.timer)
    openTimer.current = null
  }, [])

  // ─── Reading where the pointer is ───────────────────────────────────────

  // Positions are relative to the tree. Scrolling changes only its origin.
  // Opening a group or mounting deferred rows can change its dimensions.
  const measure = useCallback((drag: DragSession, bounds: DOMRect): DropHint | null => {
    const root = rootRef.current
    if (!root) return null
    const { top, height, width } = bounds
    if (!drag.geometry || height !== drag.geometry.height || width !== drag.geometry.width) {
      const rows: DropRow[] = []
      for (const element of root.querySelectorAll<HTMLElement>('[data-tree-header], [data-tree-leaf]')) {
        if (drag.element.contains(element)) continue
        const rect = element.getBoundingClientRect()
        if (!rect.height) continue
        const bounds = { top: rect.top - top, bottom: rect.bottom - top }
        if (element.dataset.treeLeaf !== undefined) {
          rows.push({ kind: 'leaf', id: element.dataset.treeLeaf, group: element.dataset.treeLeafGroup ?? '', ...bounds })
        } else {
          rows.push({ kind: 'header', group: element.dataset.treeHeader ?? '', open: element.dataset.open === 'true', ...bounds })
        }
      }
      const box = drag.element.getBoundingClientRect()
      const header = drag.element.querySelector<HTMLElement>('[data-tree-header]')
      const origin = top + drag.offset
      const own = { top: box.top - origin, bottom: box.bottom - origin, headerBottom: (header?.getBoundingClientRect().bottom ?? box.bottom) - origin }
      drag.geometry = { height, width, rows, own }
    }
    const { rows, own } = drag.geometry
    return dropHint(drag.start, drag.node, rows, drag.pointerY - top, own)
  }, [])

  const scrollNearEdges = useCallback((drag: DragSession) => {
    const viewport = rootRef.current?.closest<HTMLElement>('[data-slot="scroll-area-viewport"], [data-scroll-root]')
    if (!viewport) return
    const rect = viewport.getBoundingClientRect()
    const speed = (distance: number) => Math.ceil(MAX_SCROLL_PX_PER_FRAME * (1 - Math.max(0, distance) / SCROLL_EDGE_PX))
    const fromTop = drag.pointerY - rect.top
    const fromBottom = rect.bottom - drag.pointerY
    if (fromTop < SCROLL_EDGE_PX) viewport.scrollTop -= speed(fromTop)
    else if (fromBottom < SCROLL_EDGE_PX) viewport.scrollTop += speed(fromBottom)
  }, [])

  // ─── Applying a move ────────────────────────────────────────────────────

  const commit = useCallback(async (before: SidebarLayout, node: TreeNode, result: Extract<MoveResult, { ok: true }>) => {
    latest.current.onLayoutChange(result.layout)
    const saved = await latest.current.onMove(arrangementOf(before, node, result))
    if (saved === false) latest.current.onLayoutChange(before)
  }, [])

  const beginDrag = useCallback((node: TreeNode, element: HTMLElement, event: ReactPointerEvent<HTMLButtonElement>) => {
    const root = rootRef.current
    if (!root || session.current || !event.isPrimary || event.button !== 0) return
    const { pointerId, clientY } = event
    const grip = event.currentTarget
    grip.setPointerCapture(pointerId)
    const drag: DragSession = {
      node, element, start: latest.current.layout, pointerY: clientY, startY: clientY,
      rootTop: root.getBoundingClientRect().top, offset: 0, frame: 0,
    }
    session.current = drag
    let active = false
    let highlighted: Exclude<DropHint, { kind: 'between' }> | null = null

    const tick = () => {
      if (session.current !== drag) return
      scrollNearEdges(drag)
      drag.frame = requestAnimationFrame(tick)
      const bounds = root.getBoundingClientRect()
      const offset = drag.pointerY - drag.startY + drag.rootTop - bounds.top
      if (drag.offset === offset && drag.geometry?.height === bounds.height && drag.geometry.width === bounds.width) return
      const next = measure(drag, bounds)
      // Follow the pointer without re-rendering the tree on every frame.
      if (drag.offset !== offset) {
        drag.offset = offset
        element.style.translate = `0 ${offset}px`
      }
      const line = lineRef.current
      if (line) {
        const hidden = next?.kind !== 'between'
        if (line.hidden !== hidden) line.hidden = hidden
        if (next?.kind === 'between') line.style.top = `${next.line}px`
      }
      const folder = next && next.kind !== 'between' ? next : null
      if (folder?.kind !== highlighted?.kind || folder?.folder !== highlighted?.folder) {
        highlighted = folder
        setHint(folder)
      }
      const over = next?.kind === 'into' ? next.folder : null
      if (over && latest.current.collapsed.has(over)) {
        if (openTimer.current?.group !== over) {
          clearOpenTimer()
          openTimer.current = { group: over, timer: window.setTimeout(() => latest.current.onOpen(over), OPEN_AFTER_MS) }
        }
      } else clearOpenTimer()
    }

    const move = (e: PointerEvent) => {
      if (e.pointerId !== pointerId) return
      drag.pointerY = e.clientY
      if (active || Math.abs(drag.pointerY - drag.startY) < 3) return
      active = true
      element.dataset.lifted = 'true'
      setDragging(true)
      drag.frame = requestAnimationFrame(tick)
    }
    const finish = (e?: PointerEvent) => {
      if (e && e.pointerId !== pointerId) return
      if (e) drag.pointerY = e.clientY
      const final = active && e?.type === 'pointerup' ? measure(drag, root.getBoundingClientRect()) : null
      stopListening.current?.()
      stopListening.current = null
      session.current = null
      cancelAnimationFrame(drag.frame)
      clearOpenTimer()
      if (grip.hasPointerCapture(pointerId)) grip.releasePointerCapture(pointerId)
      if (!active) return
      element.style.translate = ''
      delete element.dataset.lifted
      setDragging(false)
      setHint(null)
      if (!final) return
      const result = final.kind === 'refused' ? final : applyMove(drag.start, node, final.destination)
      if ('reason' in result) {
        if (result.reason === 'name-clash' && node.kind === 'group') {
          latest.current.onRefuse(result.reason, groupName(node.path), 'folder' in result ? result.folder : result.parent)
        }
      } else if (result.changed) void commit(drag.start, node, result)
    }
    const cancel = () => finish()
    const escape = (e: KeyboardEvent) => { if (e.key === 'Escape') cancel() }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', finish)
    window.addEventListener('pointercancel', finish)
    grip.addEventListener('lostpointercapture', finish)
    window.addEventListener('blur', cancel)
    window.addEventListener('keydown', escape)
    stopListening.current = () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', finish)
      window.removeEventListener('pointercancel', finish)
      grip.removeEventListener('lostpointercapture', finish)
      window.removeEventListener('blur', cancel)
      window.removeEventListener('keydown', escape)
    }
  }, [measure, scrollNearEdges, clearOpenTimer, commit])

  const keyMove = useCallback((node: TreeNode, key: MoveKey) => {
    const { layout: current } = latest.current
    const destination = keyDestination(current, node, key)
    if (!destination) return
    const result = applyMove(current, node, destination)
    if (!result.ok) {
      if (result.reason === 'name-clash') latest.current.onRefuse('name-clash', node.kind === 'group' ? groupName(node.path) : '', result.parent)
      return
    }
    if (!result.changed) return
    if (result.placement.parent && latest.current.collapsed.has(result.placement.parent)) latest.current.onOpen(result.placement.parent)
    const name = node.kind === 'group' ? groupName(node.path) : latest.current.nameOfMonitor(node.id)
    setAnnouncement(moveAnnouncement(name, result))
    setMovedKey(nodeKey(result.node))
    void commit(current, node, result)
  }, [commit])

  useEffect(() => onDraggingChange?.(dragging), [dragging, onDraggingChange])

  // Moving a row drops its grip's place in the page and can lose focus: put it back.
  useEffect(() => {
    if (!movedKey) return
    const grip = rootRef.current?.querySelector<HTMLElement>(`[data-tree-grip="${CSS.escape(movedKey)}"]`)
    if (grip && document.activeElement !== grip) grip.focus()
    const timer = window.setTimeout(() => setMovedKey(null), 260)
    return () => window.clearTimeout(timer)
  }, [movedKey, layout])

  // A tree that goes while something is held must not leave a loop or a listener.
  useEffect(
    () => () => {
      if (session.current) cancelAnimationFrame(session.current.frame)
      stopListening.current?.()
      if (openTimer.current) window.clearTimeout(openTimer.current.timer)
    },
    []
  )

  const hasFolders = foldersOf(layout, '').length > 0
  const api: TreeApi = {
    layout,
    collapsed,
    disabled,
    dragging,
    movedKey,
    hint,
    nameOfMonitor,
    renderFolder,
    renderLeaf,
    renderEmpty,
    renderUngrouped,
    showUngrouped: hasFolders && !!renderUngrouped && (leavesOf(layout, '').length > 0 || dragging),
    beginDrag,
    keyMove,
  }

  return (
    <TreeContext.Provider value={api}>
      <div
        ref={rootRef}
        role="presentation"
        data-tree-root
        // While a row is held, what is under the pointer must not react to it.
        className={[className, 'relative', dragging ? 'pointer-events-none select-none' : ''].filter(Boolean).join(' ')}
      >
        <Level parent="" depth={0} />
        {dragging && (
          <div ref={lineRef} hidden aria-hidden="true" className="pointer-events-none absolute inset-x-2 z-20 h-0.5 -translate-y-1/2 rounded-full bg-primary" />
        )}
        <div role="status" aria-live="polite" className="sr-only">{announcement}</div>
      </div>
    </TreeContext.Provider>
  )
}

// ─── One level ──────────────────────────────────────────────────────────────

function Level({ parent, depth }: { parent: string; depth: number }) {
  const api = useTree()
  const folders = foldersOf(api.layout, parent)
  const leaves = leavesOf(api.layout, parent)
  const ungrouped = parent === '' && api.showUngrouped && api.renderUngrouped
  return (
    <>
      {folders.length > 0 && (
        <div role="presentation">
          {folders.map((path, index) => (
            <FolderNode key={path} path={path} depth={depth} position={index + 1} count={folders.length} />
          ))}
        </div>
      )}
      {ungrouped && (
        <div data-tree-header="" data-open="true">
          {api.renderUngrouped?.({ dropState: dropStateOf(api.hint, ''), dragging: api.dragging })}
        </div>
      )}
      {leaves.length > 0 && (
        <div role="presentation">
          {leaves.map((id, index) => (
            <LeafNode key={id} id={id} group={parent} depth={parent === '' ? (api.showUngrouped ? 1 : 0) : depth} position={index + 1} count={leaves.length} />
          ))}
        </div>
      )}
    </>
  )
}

function dropStateOf(hint: DropHint | null, group: string): FolderDropState | undefined {
  if (!hint) return undefined
  if (hint.kind === 'into' && hint.folder === group) return 'into'
  if (hint.kind === 'refused' && hint.folder === group) return 'refused'
  return undefined
}

function FolderNode({ path, depth, position, count }: { path: string; depth: number; position: number; count: number }) {
  const api = useTree()
  const collapsed = api.collapsed.has(path)
  const node = useMemo<TreeNode>(() => ({ kind: 'group', path }), [path])
  const reduced = useReducedMotion()
  const fold = { initial: { height: 0, opacity: 0, overflow: 'hidden' }, animate: { height: 'auto', opacity: 1, transitionEnd: { overflow: 'visible' } }, exit: { height: 0, opacity: 0, overflow: 'hidden' }, transition: reduced || api.dragging ? { duration: 0 } : FOLD } as const
  const children = foldersOf(api.layout, path).length + leavesOf(api.layout, path).length
  return (
    <NodeItem node={node} label={`the group ${groupLabel(path)}`} position={position} count={count}>
      {(grip) => (
        <>
          <div data-tree-header={path} data-open={!collapsed}>
            {api.renderFolder({ path, name: groupName(path), depth, collapsed, grip, dropState: dropStateOf(api.hint, path) })}
          </div>
          <AnimatePresence initial={false}>
            {!collapsed && (
              <motion.div key="body" role="presentation" {...fold}>
                <Level parent={path} depth={depth + 1} />
                {children === 0 && api.renderEmpty?.(path, depth)}
              </motion.div>
            )}
          </AnimatePresence>
        </>
      )}
    </NodeItem>
  )
}

function LeafNode({ id, group, depth, position, count }: { id: string; group: string; depth: number; position: number; count: number }) {
  const api = useTree()
  const node = useMemo<TreeNode>(() => ({ kind: 'monitor', id }), [id])
  return (
    <NodeItem node={node} label={api.nameOfMonitor(id)} position={position} count={count} className="border-t border-border">
      {(grip) => (
        <div data-tree-leaf={id} data-tree-leaf-group={group}>
          {api.renderLeaf({ id, group, depth, grip })}
        </div>
      )}
    </NodeItem>
  )
}

// ─── A row you can lift ─────────────────────────────────────────────────────

function NodeItem({
  node,
  label,
  position,
  count,
  className,
  children,
}: {
  node: TreeNode
  label: string
  position: number
  count: number
  className?: string
  children: (grip: TreeGrip | undefined) => ReactNode
}) {
  const api = useTree()
  const { beginDrag, keyMove, disabled } = api
  const key = nodeKey(node)

  const grip = useMemo<TreeGrip | undefined>(
    () =>
      disabled
        ? undefined
        : {
            type: 'button',
            'data-tree-grip': key,
            'aria-label': `Move ${label}. Position ${position} of ${count}. Use the up and down arrow keys to move it, left to take it out of its group, right to put it into the group above.`,
            onPointerDown: (event: ReactPointerEvent<HTMLButtonElement>) => {
              const element = event.currentTarget.closest<HTMLElement>('[data-tree-node]')
              if (element) beginDrag(node, element, event)
            },
            onClick: event => event.stopPropagation(),
            onKeyDown: (event: ReactKeyboardEvent<HTMLButtonElement>) => {
              const move = KEY_FOR[event.key]
              if (!move) return
              event.preventDefault()
              event.stopPropagation()
              keyMove(node, move)
            },
          },
    [disabled, key, label, position, count, beginDrag, keyMove, node]
  )

  return (
    <div
      data-tree-node
      data-lifted={api.movedKey === key || undefined}
      role="presentation"
      className={['relative data-lifted:z-10 data-lifted:rounded-xl data-lifted:bg-card data-lifted:shadow-[var(--shadow-floating)] data-lifted:ring-1 data-lifted:ring-border', className].filter(Boolean).join(' ')}
    >
      {children(grip)}
    </div>
  )
}
