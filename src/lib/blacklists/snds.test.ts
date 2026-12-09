import { describe, expect, it, vi } from 'vitest'
import { createSndsCache, fetchSndsFeeds, SNDS_CACHE_MS, SNDS_FAILURE_CACHE_MS, testSndsKey } from './snds'
import { readSndsKey } from './store'

const KEY = 'a1b2c3d4-e5f6-7890-abcd-ef0123456789'

const STATUS = '192.0.2.0,192.0.2.255,Yes,Blocked\n203.0.113.4,203.0.113.4,Yes,\n'
const DAILY = '192.0.2.1,a,b,1,1,1,RED,1.2%,,,2,h,m,\n'

const csv = (text: string, status = 200) => new Response(text, { status, headers: { 'content-type': 'text/csv' } })

/** A fetch that answers each feed from a table, and keeps the addresses it was asked. */
function fakeFetch(answers: { status?: () => Response; data?: () => Response } = {}) {
  const asked: string[] = []
  const fn = vi.fn<typeof fetch>(async input => {
    const url = String(input)
    asked.push(url)
    if (url.includes('/ipStatus.aspx')) return (answers.status ?? (() => csv(STATUS)))()
    return (answers.data ?? (() => csv(DAILY)))()
  })
  return { fn, asked, calls: fn }
}

describe('fetching the feeds', () => {
  it('asks both feeds with the key, and reads them', async () => {
    const { fn, asked } = fakeFetch()
    const feeds = await fetchSndsFeeds(KEY, fn)
    expect(asked.sort()).toEqual([
      `https://sendersupport.olc.protection.outlook.com/snds/data.aspx?key=${KEY}`,
      `https://sendersupport.olc.protection.outlook.com/snds/ipStatus.aspx?key=${KEY}`,
    ])
    expect(feeds.blocked.ok && feeds.blocked.data).toHaveLength(2)
    expect(feeds.daily.ok && feeds.daily.data.get('192.0.2.1')?.filter).toBe('red')
  })

  it('says why a feed failed without the key or its address in the reason', async () => {
    const down = fakeFetch({ status: () => csv('no', 403), data: () => csv('x', 500) })
    const feeds = await fetchSndsFeeds(KEY, down.fn)
    const reasons = [feeds.blocked, feeds.daily].map(feed => (feed.ok ? '' : feed.why))
    expect(reasons[0]).toContain('refused the key')
    expect(reasons[1]).toBe('Microsoft SNDS answered HTTP 500')
    for (const reason of reasons) {
      expect(reason).not.toContain(KEY)
      expect(reason).not.toContain('https://')
    }

    const unreachable = (async () => {
      throw Object.assign(new Error(`fetch failed for https://x/?key=${KEY}`), { name: 'TypeError' })
    }) as unknown as typeof fetch
    const failed = await fetchSndsFeeds(KEY, unreachable)
    expect(failed.blocked).toEqual({ ok: false, why: 'Microsoft SNDS could not be reached' })

    const slow = (async () => {
      throw Object.assign(new Error('timed out'), { name: 'TimeoutError' })
    }) as unknown as typeof fetch
    expect(((await fetchSndsFeeds(KEY, slow)).blocked as { why: string }).why).toBe('Microsoft SNDS did not answer within 15 seconds')
  })

  it('takes a page for an answer that is not data, as a bad key gets', async () => {
    const { fn } = fakeFetch({ status: () => csv('<html><body>Error</body></html>') })
    const feeds = await fetchSndsFeeds(KEY, fn)
    expect(feeds.blocked.ok).toBe(false)
    expect(feeds.daily.ok).toBe(true)
  })

  it('does not follow a redirect', async () => {
    const { fn, calls } = fakeFetch()
    await fetchSndsFeeds(KEY, fn)
    expect(calls.mock.calls[0][1]).toMatchObject({ redirect: 'manual' })
  })
})

describe('Settings test', () => {
  it('counts the blocked ranges and addresses', async () => {
    expect(await testSndsKey(KEY, fakeFetch().fn)).toEqual({ ok: true, ranges: 2, addresses: 257 })
    expect(await testSndsKey(KEY, fakeFetch({ status: () => csv('') }).fn)).toEqual({ ok: true, ranges: 0, addresses: 0 })
  })

  it('says why it could not', async () => {
    const result = await testSndsKey(KEY, fakeFetch({ status: () => csv('', 403) }).fn)
    expect(result).toMatchObject({ ok: false })
    expect(JSON.stringify(result)).not.toContain(KEY)
  })
})

describe('the shared cache', () => {
  const make = (answers?: Parameters<typeof fakeFetch>[0], key: string | null = KEY) => {
    const net = fakeFetch(answers)
    let time = 1_000
    const cache = createSndsCache({ getKey: async () => key, fetchFn: net.fn, now: () => time })
    return { net, cache, advance: (ms: number) => { time += ms } }
  }

  it('fetches once for every check, even at the same moment, and again after an hour', async () => {
    const { net, cache, advance } = make()
    const [a, b, c] = await Promise.all([cache.feeds(), cache.feeds(), cache.feeds()])
    expect(a).toBe(b)
    expect(b).toBe(c)
    await cache.feeds()
    expect(net.calls).toHaveBeenCalledTimes(2) // the two feeds, once
    advance(SNDS_CACHE_MS - 1)
    await cache.feeds()
    expect(net.calls).toHaveBeenCalledTimes(2)
    advance(2)
    await cache.feeds()
    expect(net.calls).toHaveBeenCalledTimes(4)
  })

  it('holds a failure for a shorter time, then asks again', async () => {
    const { net, cache, advance } = make({ status: () => csv('', 500) })
    const feeds = await cache.feeds()
    expect(feeds?.blocked.ok).toBe(false)
    await cache.feeds()
    expect(net.calls).toHaveBeenCalledTimes(2)
    advance(SNDS_FAILURE_CACHE_MS + 1)
    await cache.feeds()
    expect(net.calls).toHaveBeenCalledTimes(4)
  })

  it('is null, and fetches nothing, while no key is set', async () => {
    const { net, cache } = make(undefined, null)
    expect(await cache.feeds()).toBeNull()
    expect(net.calls).not.toHaveBeenCalled()
  })

  it('fetches again once cleared, as when the key changes', async () => {
    const { net, cache } = make()
    await cache.feeds()
    cache.clear()
    await cache.feeds()
    expect(net.calls).toHaveBeenCalledTimes(4)
  })
})

describe('the key', () => {
  it('is checked for its shape, not its truth', () => {
    expect(readSndsKey(` ${KEY} `)).toEqual({ ok: true, key: KEY })
    expect(readSndsKey('')).toMatchObject({ ok: false })
    expect(readSndsKey(undefined)).toMatchObject({ ok: false })
    expect(readSndsKey('abc&date=010101')).toMatchObject({ ok: false })
  })
})
