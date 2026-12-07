import type { MonitorFilter } from '@/lib/targets/monitor-state'

/**
 * What the Monitors page keeps for the length of the visit, so that leaving
 * it for a monitor and coming back, by a breadcrumb or the browser's Back
 * button, finds the page as it was left: the search, the filter and how far
 * down it was scrolled. Held in memory, not in the address or in storage: it
 * is a place to come back to, not something to bookmark, and a reload starts
 * afresh. Which groups are folded is kept for longer, in storage.
 */

export interface MonitorsPlace {
  search: string
  filter: MonitorFilter
  scrollTop: number
}

const place: MonitorsPlace = { search: '', filter: 'all', scrollTop: 0 }

export function readMonitorsPlace(): MonitorsPlace {
  return { ...place }
}

export function rememberMonitorsPlace(change: Partial<MonitorsPlace>) {
  Object.assign(place, change)
}

/** Said on the window when something outside the page asks it to open the form for a new group. */
export const CREATE_GROUP_EVENT = 'clearping:create-group'
let createGroupAsked = false

/**
 * Ask the Monitors page for its form for a new group. Asked before the page
 * is on screen, it is opened once the page is; asked while it is, at once.
 */
export function requestCreateGroup() {
  createGroupAsked = true
  window.dispatchEvent(new Event(CREATE_GROUP_EVENT))
}

/** Whether a new group was asked for and not yet opened: reading it answers the request. */
export function takeCreateGroupRequest(): boolean {
  const asked = createGroupAsked
  createGroupAsked = false
  return asked
}
