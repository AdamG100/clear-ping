import type { DashboardPage, SettingsSection } from '@/lib/dashboard-pages'
import { groupName, groupWithAncestors, normalizeGroupPath } from '@/lib/targets/group-path'

/**
 * The breadcrumbs at the top of a page: where it sits, from the page it
 * belongs to down to itself. Pure.
 *
 * A monitor and a group are not pages of their own (they have no address of
 * their own), so a crumb can lead to one of those too.
 */

/** Where a crumb leads. */
export type Place =
  | { kind: 'page'; page: DashboardPage }
  | { kind: 'group'; group: string }
  | { kind: 'monitor'; id: string }

export interface Crumb {
  label: string
  /** Absent on the last: the page itself. */
  to?: Place
}

/** What is on screen: the address's page, or else the group or monitor chosen. */
export interface CrumbView {
  page: DashboardPage | null
  group: string | null
  monitor: { id: string; name: string; group?: string | null; blacklist?: boolean } | null
}

/** The names that are not in the address. Any of them may not be known yet. */
export interface CrumbNames {
  settingsSection: (section: SettingsSection) => string
  monitor: (id: string) => string | undefined
  /** Whether the monitor is a blacklist check, which is filed under Blacklists and not Monitors. */
  isBlacklist?: (id: string) => boolean
  alert: (id: string) => string | undefined
  prefix: (id: string) => string | undefined
  game: (id: string) => string | undefined
}

const page = (page: DashboardPage): Place => ({ kind: 'page', page })

/** Monitors, and the groups down to `group`. */
function underMonitors(group: string | null | undefined): Crumb[] {
  const path = normalizeGroupPath(group)
  return [
    { label: 'Monitors', to: page({ kind: 'monitors' }) },
    ...(path ? groupWithAncestors(path) : []).map(each => ({ label: groupName(each), to: { kind: 'group', group: each } as Place })),
  ]
}

/** The crumbs for what is on screen; none for the Overview, which is where it all starts. */
export function crumbsFor(view: CrumbView, names: CrumbNames): Crumb[] {
  const { page: current } = view
  let crumbs: Crumb[]

  switch (current?.kind) {
    case undefined:
      if (view.group) crumbs = underMonitors(view.group)
      else if (view.monitor?.blacklist) crumbs = [{ label: 'Blacklists', to: page({ kind: 'blacklists' }) }, { label: view.monitor.name, to: { kind: 'monitor', id: view.monitor.id } }]
      else if (view.monitor) crumbs = [...underMonitors(view.monitor.group), { label: view.monitor.name, to: { kind: 'monitor', id: view.monitor.id } }]
      else return []
      break
    case 'overview':
      return []
    case 'monitors':
      crumbs = [{ label: 'Monitors', to: page(current) }]
      break
    case 'blacklists':
      crumbs = [{ label: 'Blacklists', to: page(current) }]
      break
    case 'target-new':
      if (current.monitorKind === 'blacklist') {
        crumbs = [{ label: 'Blacklists', to: page({ kind: 'blacklists' }) }, { label: 'New blacklist check' }]
        break
      }
      crumbs = [...underMonitors(current.group), { label: 'New monitor' }]
      // A copy is a new monitor too, but not one in a group of its own choosing.
      if (current.from) crumbs = [{ label: 'Monitors', to: page({ kind: 'monitors' }) }, { label: 'New monitor' }]
      break
    case 'target-edit': {
      const name = names.monitor(current.id)
      const blacklist = names.isBlacklist?.(current.id) === true
      crumbs = [
        blacklist ? { label: 'Blacklists', to: page({ kind: 'blacklists' }) } : { label: 'Monitors', to: page({ kind: 'monitors' }) },
        { label: name ?? 'Monitor', to: { kind: 'monitor', id: current.id } },
        { label: 'Edit' },
      ]
      break
    }
    case 'alerts':
      crumbs = [{ label: 'Alerts', to: page(current) }]
      break
    case 'alert-new':
      crumbs = [{ label: 'Alerts', to: page({ kind: 'alerts' }) }, { label: 'New alert' }]
      break
    case 'alert-edit':
      crumbs = [
        { label: 'Alerts', to: page({ kind: 'alerts' }) },
        { label: names.alert(current.id) ?? 'Alert' },
        { label: 'Edit' },
      ]
      break
    case 'settings':
      // "Settings" leads to where Settings opens, the section is the page.
      crumbs = [{ label: 'Settings', to: page({ kind: 'settings', section: 'access' }) }, { label: names.settingsSection(current.section) }]
      break
    case 'patch-notes':
      crumbs = [{ label: 'Patch notes', to: page(current) }]
      break
    case 'routing':
      crumbs = [{ label: 'Routing', to: page(current) }]
      break
    case 'routing-prefix':
      crumbs = [{ label: 'Routing', to: page({ kind: 'routing' }) }, { label: names.prefix(current.id) ?? 'Prefix' }]
      break
    case 'game-ping':
      crumbs = [{ label: 'Game Server Ping', to: page({ kind: 'game-ping' }) }]
      if (current.game) crumbs.push({ label: names.game(current.game) ?? current.game })
      break
  }

  // The last is the page itself: not a link.
  const last = crumbs.length - 1
  return crumbs.map((crumb, index) => (index === last ? { label: crumb.label } : crumb))
}

/** The crumb before the last: where "back to the parent" goes, on a phone. */
export function parentCrumb(crumbs: Crumb[]): Crumb | null {
  return crumbs.length >= 2 ? crumbs[crumbs.length - 2] : null
}
