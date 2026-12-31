import { lookUpResource, type ResourceLookup } from './ripestat'

/**
 * Looking a resource up for whoever is about to watch it, held to a pace.
 *
 * Each lookup is several questions to RIPEstat, a free service that asks not to
 * be flooded, and anyone who may look at ClearPing may ask for one. So an
 * answer is kept a few minutes, the same question asked twice is asked once,
 * and there are only so many new ones in a minute, across everyone.
 */

const KEPT_MS = 5 * 60_000
const MAX_KEPT = 200
const WINDOW_MS = 60_000
/** More than someone trying addresses in the form gets through. */
export const MAX_LOOKUPS_PER_MINUTE = 30

export class LookupBusyError extends Error {
  constructor() {
    super('Too many addresses were looked up in the last minute. Try again shortly.')
  }
}

const kept = new Map<string, { at: number; found: Promise<ResourceLookup> }>()
let asked: number[] = []

export function lookUpKept(resource: string, now = Date.now(), look = lookUpResource): Promise<ResourceLookup> {
  const key = resource.trim().toLowerCase()
  const before = kept.get(key)
  if (before && now - before.at < KEPT_MS) return before.found

  asked = asked.filter(at => now - at < WINDOW_MS)
  if (asked.length >= MAX_LOOKUPS_PER_MINUTE) return Promise.reject(new LookupBusyError())
  asked.push(now)

  const found = look(resource)
  kept.delete(key)
  kept.set(key, { at: now, found })
  // The oldest goes first: a Map keeps the order things were put in.
  if (kept.size > MAX_KEPT) kept.delete(kept.keys().next().value!)
  // One that failed may work the next time.
  found.catch(() => { if (kept.get(key)?.found === found) kept.delete(key) })
  return found
}
