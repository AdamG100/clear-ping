import { parseDailyData, parseIpStatus, setSndsSource, type SndsFeed, type SndsFeeds } from '@/lib/probes/blacklist/snds'
import { getSndsKey } from './store'

/**
 * Fetching Microsoft SNDS's two feeds for the blacklist checks, once and shared.
 *
 * Every blacklist monitor with a Microsoft list reads the same two feeds, so
 * they are fetched at most once an hour and reused (an answer that failed for
 * ten minutes, so a monitor that finds it down does not ask again at once). The
 * key is in the address of each request, so neither is ever written to a log or
 * put in an error: what goes out is only what Microsoft said, or that it could
 * not be reached.
 */

export const SNDS_BASE = 'https://sendersupport.olc.protection.outlook.com/snds'

/** How long a request may take. */
export const SNDS_TIMEOUT_MS = 15_000

/** How long the feeds are reused. */
export const SNDS_CACHE_MS = 60 * 60 * 1000

/** How long a failure is reused. */
export const SNDS_FAILURE_CACHE_MS = 10 * 60 * 1000

/** The most a feed may be before it is refused: a daily file is a row for each address sent from. */
const MAX_BYTES = 20 * 1024 * 1024

type FetchFn = typeof fetch

type Fetched = { ok: true; text: string } | { ok: false; why: string }

async function fetchFeed(feed: 'ipStatus' | 'data', key: string, fetchFn: FetchFn): Promise<Fetched> {
  try {
    const response = await fetchFn(`${SNDS_BASE}/${feed}.aspx?key=${encodeURIComponent(key)}`, {
      redirect: 'manual',
      cache: 'no-store',
      headers: { Accept: 'text/csv, text/plain' },
      signal: AbortSignal.timeout(SNDS_TIMEOUT_MS),
    })
    if (response.status === 401 || response.status === 403) {
      return { ok: false, why: `Microsoft SNDS refused the key (HTTP ${response.status}): check it, and that Automated Data Access is on` }
    }
    if (response.status < 200 || response.status > 299) return { ok: false, why: `Microsoft SNDS answered HTTP ${response.status}` }
    const length = Number(response.headers.get('content-length'))
    if (Number.isFinite(length) && length > MAX_BYTES) return { ok: false, why: 'Microsoft SNDS answered with more data than expected' }
    const text = await response.text()
    if (text.length > MAX_BYTES) return { ok: false, why: 'Microsoft SNDS answered with more data than expected' }
    return { ok: true, text }
  } catch (error) {
    const name = (error as { name?: string } | null)?.name
    return {
      ok: false,
      why: name === 'TimeoutError' || name === 'AbortError'
        ? `Microsoft SNDS did not answer within ${SNDS_TIMEOUT_MS / 1000} seconds`
        : 'Microsoft SNDS could not be reached',
    }
  }
}

/** Both feeds, fetched together. */
export async function fetchSndsFeeds(key: string, fetchFn: FetchFn = fetch): Promise<SndsFeeds> {
  const [status, daily] = await Promise.all([fetchFeed('ipStatus', key, fetchFn), fetchFeed('data', key, fetchFn)])
  const read = <T,>(fetched: Fetched, parse: (text: string) => SndsFeed<T>): SndsFeed<T> => (fetched.ok ? parse(fetched.text) : fetched)
  return { blocked: read(status, parseIpStatus), daily: read(daily, parseDailyData) }
}

export type SndsTestResult =
  | { ok: true; ranges: number; addresses: number }
  | { ok: false; why: string }

/** Settings' Test: the IP status feed, and how much of it is blocked. Nothing is kept. */
export async function testSndsKey(key: string, fetchFn: FetchFn = fetch): Promise<SndsTestResult> {
  const fetched = await fetchFeed('ipStatus', key, fetchFn)
  if (!fetched.ok) return fetched
  const parsed = parseIpStatus(fetched.text)
  if (!parsed.ok) return { ok: false, why: parsed.why }
  return { ok: true, ranges: parsed.data.length, addresses: parsed.data.reduce((sum, range) => sum + (range.last - range.first + 1), 0) }
}

interface CacheOptions {
  /** The key, or null while none is set. */
  getKey: () => Promise<string | null>
  fetchFn?: FetchFn
  now?: () => number
}

export interface SndsCache {
  feeds(): Promise<SndsFeeds | null>
  /** Forget what was fetched: the key changed. */
  clear(): void
}

export function createSndsCache(options: CacheOptions): SndsCache {
  const now = options.now ?? Date.now
  let entry: { key: string; feeds: SndsFeeds; until: number } | null = null
  let inFlight: { key: string; promise: Promise<SndsFeeds> } | null = null
  let generation = 0

  return {
    async feeds() {
      const key = await options.getKey()
      if (!key) return null
      if (entry && entry.key === key && now() < entry.until) return entry.feeds
      if (inFlight && inFlight.key === key) return inFlight.promise

      const started = generation
      const promise = fetchSndsFeeds(key, options.fetchFn).then(feeds => {
        const failed = !feeds.blocked.ok || !feeds.daily.ok
        if (started === generation) entry = { key, feeds, until: now() + (failed ? SNDS_FAILURE_CACHE_MS : SNDS_CACHE_MS) }
        return feeds
      })
      inFlight = { key, promise }
      try {
        return await promise
      } finally {
        if (inFlight?.promise === promise) inFlight = null
      }
    },
    clear() {
      generation++
      entry = null
      inFlight = null
    },
  }
}

const CACHE = Symbol.for('clearping.sndsCache')

type CacheGlobal = typeof globalThis & { [CACHE]?: SndsCache }

/** The dashboard's own cache, shared by the scheduler and the routes though they are bundled apart. */
export function sndsCache(): SndsCache {
  const store = globalThis as CacheGlobal
  return (store[CACHE] ??= createSndsCache({ getKey: getSndsKey }))
}

/** Lets blacklist checks read the feeds. Called once when the server starts. */
export function startSnds(): void {
  setSndsSource(() => sndsCache().feeds())
}
