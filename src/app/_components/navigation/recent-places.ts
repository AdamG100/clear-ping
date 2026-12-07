import { parseRecent, pushRecent } from '@/lib/navigation/recent'
import { isRememberable } from '@/lib/navigation/switcher'

/** Where the places opened lately are kept, for the quick switcher to offer first. */
const KEY = 'recentPlaces'

export function readRecent(): string[] {
  try {
    return parseRecent(localStorage.getItem(KEY))
  } catch {
    return []
  }
}

/** Put a place at the front of the list. An action is not a place, and is not kept. */
export function rememberPlace(key: string) {
  if (!isRememberable(key)) return
  try {
    localStorage.setItem(KEY, JSON.stringify(pushRecent(readRecent(), key)))
  } catch {
    // Not remembered for next time; the switcher still works.
  }
}
