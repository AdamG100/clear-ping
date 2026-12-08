/**
 * The keyboard shortcuts, in one list that both the key handler and the
 * dialog that lists them read. Pure: what a key means, not how it is heard.
 */

export type ShortcutAction =
  | 'search'
  | 'help'
  | 'previous-monitor'
  | 'next-monitor'
  | 'go-overview'
  | 'go-monitors'
  | 'go-alerts'
  | 'go-routing'
  | 'go-settings'

export interface Shortcut {
  action: ShortcutAction
  /** The keys in turn: `g` then `m` is ['g', 'm']. */
  keys: string[]
  description: string
  /** Where it applies, for the list. */
  scope: 'Anywhere' | 'Monitors' | 'On a monitor'
}

export const SHORTCUTS: Shortcut[] = [
  { action: 'go-overview', keys: ['g', 'o'], description: 'Go to Overview', scope: 'Anywhere' },
  { action: 'go-monitors', keys: ['g', 'm'], description: 'Go to Monitors', scope: 'Anywhere' },
  { action: 'go-alerts', keys: ['g', 'a'], description: 'Go to Alerts', scope: 'Anywhere' },
  { action: 'go-routing', keys: ['g', 'r'], description: 'Go to Routing', scope: 'Anywhere' },
  { action: 'go-settings', keys: ['g', 's'], description: 'Go to Settings', scope: 'Anywhere' },
  { action: 'help', keys: ['?'], description: 'Show these shortcuts', scope: 'Anywhere' },
  { action: 'search', keys: ['/'], description: 'Search the monitors', scope: 'Monitors' },
  { action: 'previous-monitor', keys: ['['], description: 'Previous monitor', scope: 'On a monitor' },
  { action: 'next-monitor', keys: [']'], description: 'Next monitor', scope: 'On a monitor' },
]

/** What opens the quick switcher: said in the list, handled apart because it works while typing. */
export const SWITCHER_KEYS = { windows: 'Ctrl K', mac: '⌘ K' } as const

/** How long after `g` the key that finishes it is waited for. */
export const SEQUENCE_MS = 1500

export type Resolution = { action: ShortcutAction } | { pending: string[] } | null

/**
 * What a key means after the keys already pressed in a sequence: an action,
 * more to wait for, or nothing. A key that means nothing after a sequence is
 * tried again on its own.
 */
export function resolveKey(pending: string[], key: string, shortcuts: Shortcut[] = SHORTCUTS): Resolution {
  const attempt = (sequence: string[]): Resolution => {
    const starting = shortcuts.filter(shortcut => sequence.every((each, index) => shortcut.keys[index] === each))
    const exact = starting.find(shortcut => shortcut.keys.length === sequence.length)
    if (exact) return { action: exact.action }
    return starting.length > 0 ? { pending: sequence } : null
  }
  return attempt([...pending, key]) ?? (pending.length > 0 ? attempt([key]) : null)
}

/** Text a person is typing into: shortcuts leave it alone. */
export function isTypingTarget(element: { tagName?: string; isContentEditable?: boolean; getAttribute?: (name: string) => string | null } | null): boolean {
  if (!element) return false
  const tag = element.tagName?.toLowerCase()
  if (tag === 'input' || tag === 'textarea' || tag === 'select') return true
  if (element.isContentEditable) return true
  const editable = element.getAttribute?.('contenteditable')
  return editable === '' || editable === 'true'
}
