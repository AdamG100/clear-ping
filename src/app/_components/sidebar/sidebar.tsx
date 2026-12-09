'use client'

import { memo, useEffect, useMemo, useRef } from 'react'
import type { ReactNode } from 'react'
import { PanelLeftClose, X } from 'lucide-react'
import { AlertsIcon, BlacklistsIcon, GamePingIcon, GuidesIcon, MonitorsIcon, OverviewIcon, PatchNotesIcon, ProbesIcon, SettingsIcon } from './nav-icons'
import { motion, useReducedMotion, type TargetAndTransition } from 'motion/react'
import { cn } from '@/lib/utils'
import { Button } from '@/components/arc/button/button'
import { ThemeSwitch } from '@/components/arc/theme-switch/theme-switch'
import { Tooltip } from '@/components/arc/tooltip/tooltip'
import { BrandMark } from '../shell/brand-mark'
import { useTheme } from '../shell/use-theme'
import type { SignedIn } from '../dashboard/use-signed-in'
import { NavRow, type NavItem } from './nav-row'
import { SidebarRail } from './sidebar-rail'
import { SwitcherButton } from './switcher-button'
import { UserCard } from './user-card'
import { UpdateNotice, useVersionStatus, VersionBadge } from './version-badge'
import { SIDEBAR_COLLAPSE_BUTTON_ID, useSidebarCollapsed } from './use-sidebar-drawer'

const ICON = { size: 16, strokeWidth: 1.75, 'aria-hidden': true } as const
/** The pages' own icons, a size up from the sidebar's other ones. */
const NAV_ICON = { ...ICON, size: 18 } as const

/** The guides, which are part of ClearPing itself. */
const DOCS_URL = '/docs'

/**
 * The buttons beside the theme switch, shaped like it: a 38px square with
 * rounded corners, rather than the wider pill a button is by default. Set as a
 * style because Arc's module outranks a class.
 */
const HEADER_BUTTON = { width: 38, minWidth: 38, height: 38, minHeight: 38, padding: 0, borderRadius: 12 } as const

// ─── Collapsing ─────────────────────────────────────────────────────────────

/** The sidebar's two widths on a wide screen: `w-80`, and `w-14` as a rail. */
const FULL_WIDTH = '320px'
const RAIL_WIDTH = '56px'

/**
 * How the sidebar folds down to its rail and back.
 *
 * The width takes the whole of the time, quick off the mark and easing to a
 * stop, with no overshoot: the page beside it is resized on every frame, and
 * a width that bounced would bounce every chart on it. What is inside changes
 * over within that time. Going down, the full contents are gone early and the
 * rail arrives as the width settles; coming back, the rail goes at once and
 * the contents follow the edge out.
 */
const COLLAPSE_TRANSITION = { duration: 0.34, ease: [0.32, 0.72, 0, 1] } as const

/** How far the sidebar's edge moves, and for how long: the page beside it is held still for that long. */
export const SIDEBAR_FOLD_PX = parseInt(FULL_WIDTH) - parseInt(RAIL_WIDTH)
export const SIDEBAR_FOLD_MS = COLLAPSE_TRANSITION.duration * 1000 + 40
const CONTENT_OUT = { duration: 0.16, ease: 'easeIn' } as const
const CONTENT_IN = { duration: 0.26, delay: 0.08, ease: [0.2, 0, 0, 1] } as const
const RAIL_IN = { duration: 0.2, delay: 0.14, ease: 'easeOut' } as const
const RAIL_OUT = { duration: 0.1, ease: 'easeIn' } as const
/** For anyone whose system asks for less motion: the same change, without the travel. */
const INSTANT = { duration: 0 } as const

/**
 * The sidebar's frame, and its folding down to a rail and back.
 *
 * The only part that knows whether it is folded: the full contents and the
 * rail are handed in already made, so folding redraws this frame and not what
 * is inside it.
 */
function SidebarFold({ className, full, rail }: { className: string; full: ReactNode; rail: ReactNode }) {
  const collapsed = useSidebarCollapsed()
  const reduceMotion = useReducedMotion()
  return (
    <motion.aside
      id="sidebar"
      // Beside the page it can be collapsed to a rail of icons, which gives
      // the page its width. What is animated is the width itself, as a
      // variable that only the wide layout reads: under `lg` the same element
      // is the drawer, whose width is not this one's to set.
      initial={false}
      animate={{ '--sidebar-width': collapsed ? RAIL_WIDTH : FULL_WIDTH } as TargetAndTransition}
      transition={reduceMotion ? INSTANT : COLLAPSE_TRANSITION}
      className={className}
    >
      {/* Everything the sidebar shows at full width. Collapsing fades it out
          where it stands, at the width it was. Inert while it is faded, so
          nothing in it can be pressed, tabbed to or read out from under the
          rail that has taken its place. */}
      <motion.div
        initial={false}
        animate={collapsed ? { opacity: 0, x: -16 } : { opacity: 1, x: 0 }}
        transition={reduceMotion ? INSTANT : collapsed ? CONTENT_OUT : CONTENT_IN}
        inert={collapsed}
        className="flex min-h-0 flex-1 flex-col lg:min-w-[calc(20rem-1px)] lg:sidebar-collapsed:hidden"
      >
        {full}
      </motion.div>

      {/* The rail comes in over the left edge as the full width fades, and
          goes as it returns. Always there, only hidden while the sidebar is
          open: made afresh at each fold, it held the fold's first frame back
          for as long as that took. */}
      <motion.div
        initial={false}
        animate={
          collapsed
            ? { opacity: 1, x: 0, visibility: 'visible', transition: reduceMotion ? INSTANT : RAIL_IN }
            : { opacity: 0, x: -8, transition: reduceMotion ? INSTANT : RAIL_OUT, transitionEnd: { visibility: 'hidden' } }
        }
        inert={!collapsed}
        aria-hidden={!collapsed || undefined}
        className="absolute inset-y-0 left-0 flex w-14 flex-col pt-(--safe-top) max-lg:hidden"
      >
        {rail}
      </motion.div>
    </motion.aside>
  )
}

// ─── The sidebar ────────────────────────────────────────────────────────────

/** The page the main pane is showing, as far as the sidebar marks one. */
export type SidebarPage = 'overview' | 'monitors' | 'blacklists' | 'alerts' | 'routing' | 'game-ping' | 'settings' | 'patch-notes'

interface SidebarProps {
  /**
   * On a narrow screen the sidebar is a drawer over the page, and this is
   * whether it is out. Beside the page, on a wide screen, it means nothing.
   */
  open?: boolean
  onClose?: () => void
  /**
   * On a wide screen, where the sidebar sits beside the page: the two ways of
   * folding it down to a rail of icons and back. Whether it is folded, it
   * reads for itself (useSidebarCollapsed).
   */
  onCollapse?: () => void
  onExpand?: () => void
  /** The page on show, which is lit. */
  current: SidebarPage | null
  onOpenOverview: () => void
  onOpenMonitors: () => void
  /** How many monitors are failing: down, or answering and losing packets. */
  failingMonitors?: number
  onOpenAlerts: () => void
  /** How many alerts are firing on at least one monitor. */
  firingAlerts?: number
  onOpenRouting?: () => void
  /** How many watched prefixes are not carried as normal. */
  routingTrouble?: number
  /** Whether BGP monitoring is on. Off, Routing is greyed out. */
  routingEnabled?: boolean
  /** Open Settings where Routing is turned on, for whoever may; otherwise its row does nothing while off. */
  onTurnOnRouting?: () => void
  onOpenBlacklists?: () => void
  /** Blacklist checks that are listed somewhere. */
  listedBlacklists?: number
  onOpenGamePing?: () => void
  onOpenSettings: () => void
  /** Opens the patch notes. */
  onOpenPatchNotes: () => void
  /** Opens the quick switcher. */
  onOpenSwitcher: () => void
  /** Who is signed in: null where nobody is, and sign-in is off. */
  signedIn: SignedIn | null
}

/**
 * Where to go, and nothing else: the pages, the help, and who is signed in.
 * What is monitored is on the Monitors page.
 *
 * Drawn again only when what it is given changes: the page around it redraws
 * for things the sidebar does not show (a chart's zoom), and redrawing it
 * each time was most of what made those slow.
 */
export const Sidebar = memo(SidebarView)

function SidebarView({
  open = false,
  onClose,
  onCollapse,
  onExpand,
  current,
  onOpenOverview,
  onOpenMonitors,
  failingMonitors = 0,
  onOpenAlerts,
  firingAlerts = 0,
  onOpenRouting,
  routingTrouble = 0,
  routingEnabled = true,
  onTurnOnRouting,
  onOpenBlacklists,
  listedBlacklists = 0,
  onOpenGamePing,
  onOpenSettings,
  onOpenPatchNotes,
  onOpenSwitcher,
  signedIn,
}: SidebarProps) {
  const closeRef = useRef<HTMLButtonElement>(null)
  const [theme, setTheme] = useTheme()
  const version = useVersionStatus()

  // Opened as a drawer, the keyboard goes with it: focus left on the button
  // that opened it would be on a page that can no longer be used.
  useEffect(() => {
    if (open) closeRef.current?.focus()
  }, [open])

  // Only the pages there is something to open: Settings is for everyone, as
  // before, and a tool is left out where it is not offered at all.
  const pages = useMemo<NavItem[]>(() => {
    const items: NavItem[] = [
      { key: 'overview', icon: <OverviewIcon {...NAV_ICON} />, label: 'Overview', current: current === 'overview', onOpen: onOpenOverview },
      {
        key: 'monitors',
        icon: <MonitorsIcon {...NAV_ICON} />,
        label: 'Monitors',
        current: current === 'monitors',
        onOpen: onOpenMonitors,
        count: failingMonitors,
        countLabel: `${failingMonitors} failing`,
      },
      ...(onOpenBlacklists
        ? [
            {
              key: 'blacklists',
              icon: <BlacklistsIcon {...NAV_ICON} />,
              label: 'Blacklists',
              current: current === 'blacklists',
              onOpen: onOpenBlacklists,
              count: listedBlacklists,
              countLabel: `${listedBlacklists} listed`,
            } satisfies NavItem,
          ]
        : []),
      {
        key: 'alerts',
        icon: <AlertsIcon {...NAV_ICON} />,
        label: 'Alerts',
        current: current === 'alerts',
        onOpen: onOpenAlerts,
        count: firingAlerts,
        countLabel: `${firingAlerts} firing`,
      },
    ]
    if (onOpenRouting) {
      items.push({
        key: 'routing',
        icon: <ProbesIcon {...NAV_ICON} />,
        label: 'Routing',
        current: current === 'routing',
        // Off, it is still the way to where it is turned on.
        onOpen: routingEnabled ? onOpenRouting : onTurnOnRouting,
        off: routingEnabled
          ? undefined
          : onTurnOnRouting
            ? 'Routing is off. Turn it on in Settings'
            : 'Routing is off. An admin can turn it on in Settings',
        count: routingTrouble,
        countTone: 'warning',
        countLabel: `${routingTrouble} prefix${routingTrouble === 1 ? '' : 'es'} not as normal`,
      })
    }
    if (onOpenGamePing) {
      items.push({ key: 'game-ping', icon: <GamePingIcon {...NAV_ICON} />, label: 'Game Server Ping', current: current === 'game-ping', onOpen: onOpenGamePing })
    }
    items.push({
      key: 'settings',
      icon: <SettingsIcon {...NAV_ICON} />,
      label: 'Settings',
      current: current === 'settings',
      onOpen: onOpenSettings,
    })
    return items
  }, [current, onOpenOverview, onOpenMonitors, failingMonitors, onOpenAlerts, firingAlerts, onOpenBlacklists, listedBlacklists, onOpenRouting, routingEnabled, onTurnOnRouting, routingTrouble, onOpenGamePing, onOpenSettings])

  const help = useMemo<NavItem[]>(
    () => [
      {
        key: 'docs',
        icon: <GuidesIcon {...NAV_ICON} />,
        label: 'Documentation',
        current: false,
        onOpen: () => window.location.assign(DOCS_URL),
      },
      { key: 'patch-notes', icon: <PatchNotesIcon {...NAV_ICON} />, label: 'Patch notes', current: current === 'patch-notes', onOpen: onOpenPatchNotes },
    ],
    [current, onOpenPatchNotes]
  )

  return (
    <>
      {/* What is behind the drawer, dimmed. Pressing it puts the drawer away. */}
      <div
        aria-hidden="true"
        onClick={onClose}
        className={cn(
          'fixed inset-0 z-30 bg-background/70 backdrop-blur-sm transition-opacity duration-200 lg:hidden',
          open ? 'opacity-100' : 'pointer-events-none opacity-0'
        )}
      />
      <SidebarFold
        className={cn(
          'flex h-full w-80 shrink-0 flex-col border-r border-sidebar-border bg-sidebar pt-(--safe-top) pl-(--safe-left)',
          // Clipped while it is wide, so that as it narrows its contents are
          // cut off at the edge instead of being squeezed.
          'lg:relative lg:w-[var(--sidebar-width,20rem)] lg:overflow-hidden',
          // Collapsed from the first paint, when it was left that way: see
          // `sidebar-collapsed` in globals.css.
          'lg:sidebar-collapsed:w-14',
          // Under `lg` there is no room to keep it beside the page, so it is a
          // drawer that slides over it. Hidden as well as moved off screen when
          // it is shut, or its buttons could still be tabbed to and read out.
          'max-lg:fixed max-lg:inset-y-0 max-lg:left-0 max-lg:z-40 max-lg:w-[min(22rem,calc(100vw-2.5rem))] max-lg:shadow-2xl',
          // Hiding waits for the slide out to finish. Showing must not wait for
          // anything: the drawer takes the keyboard's focus as it opens, and
          // nothing that is still hidden can be given it.
          'max-lg:duration-200',
          open ? 'max-lg:transition-[translate]' : 'max-lg:invisible max-lg:-translate-x-full max-lg:transition-[translate,visibility]'
        )}
        rail={<SidebarRail items={pages} help={help} onExpand={onExpand} onOpenSwitcher={onOpenSwitcher} />}
        full={
          <>
            <div className="border-b border-sidebar-border p-4">
              <div className="flex h-9 items-center gap-2">
                {/* The mark goes home, as a site's does. */}
                <button type="button" onClick={onOpenOverview} className="flex shrink-0 cursor-pointer rounded-lg" aria-label="Overview">
                  <BrandMark />
                </button>
                <h1 className="min-w-0 truncate text-base font-medium text-sidebar-foreground">ClearPing</h1>
                <div className="ml-auto flex shrink-0 items-center gap-0.5">
                  <ThemeSwitch theme={theme} variant="rise" iconOnly onThemeChange={next => setTheme(next)} />
                  <span className="lg:hidden">
                    <Button ref={closeRef} type="button" variant="secondary" size="sm" style={HEADER_BUTTON} onClick={onClose} aria-label="Close menu">
                      <X {...ICON} />
                    </Button>
                  </span>
                  {onCollapse && (
                    <span className="hidden lg:block">
                      <Tooltip content="Collapse sidebar">
                        <Button id={SIDEBAR_COLLAPSE_BUTTON_ID} type="button" variant="secondary" size="sm" style={HEADER_BUTTON} onClick={onCollapse} aria-label="Collapse sidebar">
                          <PanelLeftClose {...ICON} />
                        </Button>
                      </Tooltip>
                    </span>
                  )}
                </div>
              </div>
            </div>

            <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-3">
              <SwitcherButton onOpen={onOpenSwitcher} />

              <nav aria-label="Pages" className="flex flex-col gap-0.5">
                {pages.map(item => <NavRow key={item.key} item={item} />)}
              </nav>

              <section aria-label="Help" className="flex flex-col gap-0.5">
                <h2 className="px-3 pb-1 text-xs font-medium text-muted-foreground">Help</h2>
                <NavRow item={help[0]} />
                <div className="flex items-center gap-1 pr-3">
                  <div className="min-w-0 flex-1">
                    <NavRow item={help[1]} />
                  </div>
                  <VersionBadge version={version} onOpen={onOpenPatchNotes} />
                </div>
                <div className="pt-2">
                  <UpdateNotice version={version} onOpen={onOpenPatchNotes} />
                </div>
              </section>
            </div>

            <div className="border-t border-sidebar-border p-3 pb-[calc(0.75rem+var(--safe-bottom))] empty:hidden">
              <UserCard signedIn={signedIn} />
            </div>
          </>
        }
      />
    </>
  )
}
