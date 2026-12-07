/**
 * What the Monitors page is asked to do from outside it.
 */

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
