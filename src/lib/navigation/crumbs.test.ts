import { describe, expect, it } from 'vitest'
import type { DashboardPage } from '@/lib/dashboard-pages'
import { crumbsFor, parentCrumb, type CrumbNames, type CrumbView } from './crumbs'

const names: CrumbNames = {
  settingsSection: section => (section === 'sso' ? 'Single sign-on' : section),
  monitor: id => (id === 'm1' ? 'Cloudflare' : undefined),
  alert: id => (id === 'a1' ? 'Slow replies' : undefined),
  prefix: id => (id === 'p1' ? '203.0.113.0/24' : undefined),
  game: id => (id === 'cs2' ? 'Counter-Strike 2' : undefined),
}
const view = (page: DashboardPage | null, rest: Partial<CrumbView> = {}): CrumbView => ({ page, group: null, monitor: null, ...rest })
const labels = (v: CrumbView) => crumbsFor(v, names).map(crumb => crumb.label)

describe('crumbs', () => {
  it('has none for the overview, or when nothing is chosen', () => {
    expect(crumbsFor(view({ kind: 'overview' }), names)).toEqual([])
    expect(crumbsFor(view(null), names)).toEqual([])
  })

  it('walks down the groups to a monitor', () => {
    const crumbs = crumbsFor(view(null, { monitor: { id: 'm1', name: 'Cloudflare', group: 'Home/Lab' } }), names)
    expect(crumbs.map(crumb => crumb.label)).toEqual(['Monitors', 'Home', 'Lab', 'Cloudflare'])
    expect(crumbs[2].to).toEqual({ kind: 'group', group: 'Home/Lab' })
    expect(crumbs[3].to).toBeUndefined()
  })

  it('leaves out the group of a monitor in none', () => {
    expect(labels(view(null, { monitor: { id: 'm1', name: 'Cloudflare', group: undefined } }))).toEqual(['Monitors', 'Cloudflare'])
  })

  it('files a blacklist check under Blacklists, not Monitors', () => {
    expect(labels(view({ kind: 'blacklists' }))).toEqual(['Blacklists'])
    expect(labels(view(null, { monitor: { id: 'b1', name: 'Mail server', group: 'Mail', blacklist: true } }))).toEqual(['Blacklists', 'Mail server'])
    expect(labels(view({ kind: 'target-new', monitorKind: 'blacklist' }))).toEqual(['Blacklists', 'New blacklist check'])
    const edit = crumbsFor(view({ kind: 'target-edit', id: 'b1' }), { ...names, monitor: () => 'Mail server', isBlacklist: () => true })
    expect(edit.map(crumb => crumb.label)).toEqual(['Blacklists', 'Mail server', 'Edit'])
    expect(edit[0].to).toEqual({ kind: 'page', page: { kind: 'blacklists' } })
  })

  it('ends a group view at the group', () => {
    expect(labels(view(null, { group: 'Home/Lab' }))).toEqual(['Monitors', 'Home', 'Lab'])
  })

  it('leads each crumb but the last somewhere', () => {
    const crumbs = crumbsFor(view({ kind: 'target-edit', id: 'm1' }), names)
    expect(crumbs.map(crumb => crumb.label)).toEqual(['Monitors', 'Cloudflare', 'Edit'])
    expect(crumbs[0].to).toEqual({ kind: 'page', page: { kind: 'monitors' } })
    expect(crumbs[1].to).toEqual({ kind: 'monitor', id: 'm1' })
    expect(crumbs[2].to).toBeUndefined()
  })

  it('names the forms', () => {
    expect(labels(view({ kind: 'target-new' }))).toEqual(['Monitors', 'New monitor'])
    expect(labels(view({ kind: 'target-new', group: 'Home' }))).toEqual(['Monitors', 'Home', 'New monitor'])
    expect(labels(view({ kind: 'target-new', from: 'm1' }))).toEqual(['Monitors', 'New monitor'])
    expect(labels(view({ kind: 'alert-new' }))).toEqual(['Alerts', 'New alert'])
    expect(labels(view({ kind: 'alert-edit', id: 'a1' }))).toEqual(['Alerts', 'Slow replies', 'Edit'])
  })

  it('falls back to a plain word while a name is not known yet', () => {
    expect(labels(view({ kind: 'target-edit', id: 'zzz' }))).toEqual(['Monitors', 'Monitor', 'Edit'])
    expect(labels(view({ kind: 'routing-prefix', id: 'zzz' }))).toEqual(['Routing', 'Prefix'])
    expect(labels(view({ kind: 'game-ping', game: 'dota' }))).toEqual(['Game Server Ping', 'dota'])
  })

  it('covers the rest', () => {
    expect(labels(view({ kind: 'monitors' }))).toEqual(['Monitors'])
    expect(labels(view({ kind: 'settings', section: 'sso' }))).toEqual(['Settings', 'Single sign-on'])
    expect(labels(view({ kind: 'routing' }))).toEqual(['Routing'])
    expect(labels(view({ kind: 'routing-prefix', id: 'p1' }))).toEqual(['Routing', '203.0.113.0/24'])
    expect(labels(view({ kind: 'game-ping', game: 'cs2' }))).toEqual(['Game Server Ping', 'Counter-Strike 2'])
    expect(labels(view({ kind: 'patch-notes' }))).toEqual(['Patch notes'])
  })

  it('finds the parent for a phone', () => {
    expect(parentCrumb(crumbsFor(view({ kind: 'alert-new' }), names))?.label).toBe('Alerts')
    expect(parentCrumb(crumbsFor(view({ kind: 'monitors' }), names))).toBeNull()
  })
})
