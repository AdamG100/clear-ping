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
import { AnimatePresence, Reorder, motion, useDragControls, useMotionValue, useReducedMotion, type MotionValue, type Transition } from 'motion/react'
import { motionTokens } from '@/components/arc/lib/motion-tokens'
import { groupLabel, groupName } from '@/lib/targets/group-path'
import { UNGROUPED, type SidebarLayout } from '@/lib/targets/sidebar-layout'
import { dropHint, type DropHint, type DropRow, type OwnPlace } from '@/lib/targets/tree-drop'
import {
  applyMove,
  arrangementOf,
  foldersOf,
  keyDestination,
  leavesOf,
  moveAnnouncement,
  nodeKey,
  placementOf,
  type Arrangement,
  type MoveKey,
  type MoveRefusal,
  type MoveResult,
  type TreeNode,
} from '@/lib/targets/tree-move'

/**
 * A tree of groups and the monitors in them, rearranged by dragging a grip or
 * with the arrow keys on it. It is Arc's reorderable list (`Reorder` from
 * motion, the grip, the lift, the spring) once for each level of the tree: a
 * row reorders among its own level as it does there, and held over another
 * group's row it goes into that group instead, with a line or a highlight
 * saying where. What a row looks like is the caller's, drawn inside.
 *
 * Within a group the groups inside it come first and its monitors after.
 */

/** Held over a collapsed group this long, it opens. */
const OPEN_AFTER_MS = 600
/** Distance from the scrolled area's top or bottom edge at which it starts to scroll. */
const SCROLL_EDGE_PX = 48
const MAX_SCROLL_PX_PER_FRAME = 14
/** The drop settles on a spring close to `spring.snappy`: quick, with a hint of give. */
const SETTLE = { bounceStiffness: 520, bounceDamping: 40 }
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
  /** What is on screen: ahead of what is saved while something is held. */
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
  y: MotionValue<number>
  start: SidebarLayout
  pointerY: number
  lastY: number
  ticks: number
  frame: number
  signature: string
  moved: boolean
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
  beginDrag: (node: TreeNode, element: HTMLElement, y: MotionValue<number>, pointerY: number) => void
  endDrag: () => void
  keyMove: (node: TreeNode, key: MoveKey) => void
  reorderLevel: (parent: string, kind: TreeNode['kind'], order: string[]) => void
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
  const [lineTop, setLineTop] = useState<number | null>(null)
  const [announcement, setAnnouncement] = useState('')
  const [movedKey, setMovedKey] = useState<string | null>(null)

  // The handlers run outside the render cycle and must see what is current.
  const latest = useRef({ layout, collapsed, onLayoutChange, onMove, onRefuse, onOpen, nameOfMonitor })
  useEffect(() => {
    latest.current = { layout, collapsed, onLayoutChange, onMove, onRefuse, onOpen, nameOfMonitor }
  }, [layout, collapsed, onLayoutChange, onMove, onRefuse, onOpen, nameOfMonitor])

  const session = useRef<DragSession | null>(null)
  const hintRef = useRef<DropHint | null>(null)
  const openTimer = useRef<{ group: string; timer: number } | null>(null)
  const stopListening = useRef<(() => void) | null>(null)

  const clearOpenTimer = useCallback(() => {
    if (openTimer.current) window.clearTimeout(openTimer.current.timer)
    openTimer.current = null
  }, [])

  // ─── Reading where the pointer is ───────────────────────────────────────

  const measure = useCallback((drag: DragSession): { hint: DropHint | null; lineTop: number | null } => {
    const root = rootRef.current
    if (!root) return { hint: null, lineTop: null }
    const rows: DropRow[] = []
    for (const element of root.querySelectorAll<HTMLElement>('[data-tree-header], [data-tree-leaf]')) {
      if (drag.element.contains(element)) continue
      const rect = element.getBoundingClientRect()
      if (rect.height === 0) continue
      if (element.dataset.treeLeaf !== undefined) {
        rows.push({ kind: 'leaf', id: element.dataset.treeLeaf, group: element.dataset.treeLeafGroup ?? '', top: rect.top, bottom: rect.bottom })
      } else {
        rows.push({ kind: 'header', group: element.dataset.treeHeader ?? '', top: rect.top, bottom: rect.bottom, open: element.dataset.open === 'true' })
      }
    }
    // Where it stood before it was lifted: what is drawn has the lift's offset in it.
    const lift = drag.y.get()
    const box = drag.element.getBoundingClientRect()
    const header = drag.element.querySelector<HTMLElement>('[data-tree-header]')
    const own: OwnPlace = {
      top: box.top - lift,
      bottom: box.bottom - lift,
      headerBottom: header ? header.getBoundingClientRect().bottom - lift : box.bottom - lift,
    }
    const next = dropHint(latest.current.layout, drag.node, rows, drag.pointerY, own)
    const line = next?.kind === 'between' ? next.line - root.getBoundingClientRect().top : null
    return { hint: next, lineTop: line }
  }, [])

  const scrollNearEdges = useCallback((drag: DragSession): number => {
    const viewport = rootRef.current?.closest<HTMLElement>('[data-slot="scroll-area-viewport"], [data-scroll-root]')
    if (!viewport) return 0
    const rect = viewport.getBoundingClientRect()
    const speed = (distance: number) => Math.ceil(MAX_SCROLL_PX_PER_FRAME * (1 - Math.max(0, distance) / SCROLL_EDGE_PX))
    const before = viewport.scrollTop
    const fromTop = drag.pointerY - rect.top
    const fromBottom = rect.bottom - drag.pointerY
    if (fromTop < SCROLL_EDGE_PX) viewport.scrollTop -= speed(fromTop)
    else if (fromBottom < SCROLL_EDGE_PX) viewport.scrollTop += speed(fromBottom)
    return viewport.scrollTop - before
  }, [])

  // The loop calls itself by way of this, so it always runs the latest.
  const tickRef = useRef<() => void>(() => {})
  const tick = useCallback(() => {
    const drag = session.current
    if (!drag) return
    const scrolled = scrollNearEdges(drag)
    // Rows are read again when the pointer has moved, the page has scrolled, or now and then for rows that slid.
    drag.ticks++
    if (scrolled === 0 && drag.pointerY === drag.lastY && drag.ticks % 12 !== 0) {
      drag.frame = requestAnimationFrame(() => tickRef.current())
      return
    }
    drag.lastY = drag.pointerY
    const reading = measure(drag)
    const signature = JSON.stringify(reading.hint) + String(reading.lineTop)
    if (signature !== drag.signature || scrolled !== 0) {
      drag.signature = signature
      hintRef.current = reading.hint
      setHint(reading.hint)
      setLineTop(reading.lineTop)

      // Held over a folded group, it opens.
      const over = reading.hint?.kind === 'into' ? reading.hint.folder : null
      if (over && latest.current.collapsed.has(over)) {
        if (openTimer.current?.group !== over) {
          clearOpenTimer()
          openTimer.current = { group: over, timer: window.setTimeout(() => latest.current.onOpen(over), OPEN_AFTER_MS) }
        }
      } else {
        clearOpenTimer()
      }
    }
    drag.frame = requestAnimationFrame(() => tickRef.current())
  }, [measure, scrollNearEdges, clearOpenTimer])
  useEffect(() => {
    tickRef.current = tick
  }, [tick])

  const beginDrag = useCallback((node: TreeNode, element: HTMLElement, y: MotionValue<number>, pointerY: number) => {
    const onPointerMove = (event: PointerEvent) => {
      if (session.current) session.current.pointerY = event.clientY
    }
    window.addEventListener('pointermove', onPointerMove)
    stopListening.current = () => window.removeEventListener('pointermove', onPointerMove)
    const drag: DragSession = {
      node,
      element,
      y,
      start: latest.current.layout,
      pointerY,
      lastY: NaN,
      ticks: 0,
      frame: 0,
      signature: '',
      moved: false,
    }
    session.current = drag
    setDragging(true)
    drag.frame = requestAnimationFrame(() => tickRef.current())
  }, [])

  // ─── Applying a move ────────────────────────────────────────────────────

  const commit = useCallback(async (before: SidebarLayout, node: TreeNode, result: Extract<MoveResult, { ok: true }>) => {
    latest.current.onLayoutChange(result.layout)
    const saved = await latest.current.onMove(arrangementOf(before, node, result))
    if (saved === false) latest.current.onLayoutChange(before)
  }, [])

  const endDrag = useCallback(() => {
    const drag = session.current
    if (!drag) return
    cancelAnimationFrame(drag.frame)
    stopListening.current?.()
    stopListening.current = null
    clearOpenTimer()

    // Read once more where it was let go, rather than trusting the last frame.
    const final = measure(drag).hint
    session.current = null
    hintRef.current = null
    setDragging(false)
    setHint(null)
    setLineTop(null)

    const { node, start } = drag
    const now = placementOf(latest.current.layout, node)
    const first = placementOf(start, node)
    if (!now || !first) return

    const refuse = (reason: MoveRefusal, parent: string) => {
      latest.current.onLayoutChange(start)
      if (reason === 'name-clash') latest.current.onRefuse(reason, node.kind === 'group' ? groupName(node.path) : '', parent)
    }
    if (final?.kind === 'refused') return refuse(final.reason, final.folder)

    // Reordered among its own level, which the list has been doing as it was held:
    // that stands unless it was let go over another group.
    const destination =
      final && (final.kind === 'into' || final.destination.parent !== now.parent)
        ? final.destination
        : { parent: now.parent, index: now.index }

    const result = applyMove(start, node, destination)
    if (!result.ok) return refuse(result.reason, result.parent)
    if (!result.changed) {
      if (latest.current.layout !== start) latest.current.onLayoutChange(start)
      return
    }
    void commit(start, node, result)
  }, [measure, clearOpenTimer, commit])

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

  const reorderLevel = useCallback((parent: string, kind: TreeNode['kind'], order: string[]) => {
    // Held over a group to go into it, the groups beside it must not swap away from under it.
    if (hintRef.current && hintRef.current.kind !== 'between') return
    const current = latest.current.layout
    if (kind === 'monitor') {
      latest.current.onLayoutChange({ ...current, items: { ...current.items, [parent || UNGROUPED]: order } })
    } else if (parent) {
      latest.current.onLayoutChange({ ...current, children: { ...current.children, [parent]: order } })
    } else {
      const kept = current.groups.filter(group => group === UNGROUPED)
      latest.current.onLayoutChange({ ...current, groups: [...order, ...kept] })
    }
  }, [])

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
    endDrag,
    keyMove,
    reorderLevel,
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
        {dragging && lineTop !== null && (
          <div aria-hidden="true" className="pointer-events-none absolute inset-x-2 z-20 h-0.5 -translate-y-1/2 rounded-full bg-primary" style={{ top: lineTop }} />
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
        <Reorder.Group as="div" axis="y" values={folders} onReorder={order => api.reorderLevel(parent, 'group', order)} role="presentation">
          {folders.map((path, index) => (
            <FolderNode key={path} path={path} depth={depth} position={index + 1} count={folders.length} />
          ))}
        </Reorder.Group>
      )}
      {ungrouped && (
        <div data-tree-header="" data-open="true">
          {api.renderUngrouped?.({ dropState: dropStateOf(api.hint, ''), dragging: api.dragging })}
        </div>
      )}
      {leaves.length > 0 && (
        <Reorder.Group as="div" axis="y" values={leaves} onReorder={order => api.reorderLevel(parent, 'monitor', order)} role="presentation">
          {leaves.map((id, index) => (
            <LeafNode key={id} id={id} group={parent} depth={parent === '' ? (api.showUngrouped ? 1 : 0) : depth} position={index + 1} count={leaves.length} />
          ))}
        </Reorder.Group>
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
    <NodeItem node={node} value={path} label={`the group ${groupLabel(path)}`} position={position} count={count}>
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
    <NodeItem node={node} value={id} label={api.nameOfMonitor(id)} position={position} count={count} className="border-t border-border">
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
  value,
  label,
  position,
  count,
  className,
  children,
}: {
  node: TreeNode
  value: string
  label: string
  position: number
  count: number
  className?: string
  children: (grip: TreeGrip | undefined) => ReactNode
}) {
  const api = useTree()
  const { beginDrag, endDrag, keyMove, disabled } = api
  const controls = useDragControls()
  const reduced = useReducedMotion() ?? false
  const y = useMotionValue(0)
  const element = useRef<HTMLDivElement>(null)
  const [dragged, setDragged] = useState(false)
  // Lifted as soon as the grip is pressed, before it has moved, and let down if released where it was.
  const [pressed, setPressed] = useState(false)
  useEffect(() => {
    if (!pressed) return
    const release = () => setPressed(false)
    window.addEventListener('pointerup', release)
    window.addEventListener('pointercancel', release)
    return () => {
      window.removeEventListener('pointerup', release)
      window.removeEventListener('pointercancel', release)
    }
  }, [pressed])

  const key = nodeKey(node)
  const raised = dragged || pressed || api.movedKey === key

  const grip = useMemo<TreeGrip | undefined>(
    () =>
      disabled
        ? undefined
        : {
            type: 'button',
            'data-tree-grip': key,
            'aria-label': `Move ${label}. Position ${position} of ${count}. Use the up and down arrow keys to move it, left to take it out of its group, right to put it into the group above.`,
            onPointerDown: (event: ReactPointerEvent<HTMLButtonElement>) => {
              if (event.button !== 0) return
              setPressed(true)
              controls.start(event)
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
    [disabled, key, label, position, count, controls, keyMove, node]
  )

  return (
    <Reorder.Item
      as="div"
      ref={element}
      value={value}
      dragControls={controls}
      dragListener={false}
      dragMomentum={false}
      dragTransition={SETTLE}
      style={{ y }}
      animate={{ scale: raised && !reduced ? 1.01 : 1 }}
      transition={reduced ? { duration: 0 } : { ...motionTokens.spring.smooth, scale: motionTokens.spring.snappy }}
      data-lifted={raised || undefined}
      role="presentation"
      onDragStart={(_, info) => {
        setDragged(true)
        if (element.current) beginDrag(node, element.current, y, info.point.y - window.scrollY)
      }}
      onDragEnd={() => {
        setDragged(false)
        endDrag()
        // Reduced motion: it follows the pointer, but lands at once instead of gliding there.
        if (reduced) y.jump(0)
      }}
      className={['relative data-lifted:z-10 data-lifted:rounded-xl data-lifted:bg-card data-lifted:shadow-[var(--shadow-floating)] data-lifted:ring-1 data-lifted:ring-border', className].filter(Boolean).join(' ')}
    >
      {children(grip)}
    </Reorder.Item>
  )
}
