/**
 * The places opened most recently, for the quick switcher to offer first.
 * Each is a key such as `page:monitors` or `monitor:<id>`, newest first.
 * Pure: reading and writing the list is the switcher's.
 */

export const RECENT_LIMIT = 8

/** `key` put at the front, wherever it was, and the list kept to its limit. */
export function pushRecent(list: string[], key: string, limit = RECENT_LIMIT): string[] {
  return [key, ...list.filter(each => each !== key)].slice(0, limit)
}

/** The list as it was stored: anything that is not a list of text is none. */
export function parseRecent(stored: string | null | undefined, limit = RECENT_LIMIT): string[] {
  if (!stored) return []
  try {
    const parsed: unknown = JSON.parse(stored)
    if (!Array.isArray(parsed)) return []
    return [...new Set(parsed.filter((each): each is string => typeof each === 'string' && each !== ''))].slice(0, limit)
  } catch {
    return []
  }
}
