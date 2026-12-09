import { describe, expect, it } from 'vitest'
import { checkBlacklists, type BlacklistResolver } from './lookup'
import { blacklistById, DEFAULT_BLACKLIST_IDS, isSndsList, listsFor } from './lists'
import { parseBlacklistTarget, type BlacklistSubject } from './address'
import { askSnds, ipv4Number, parseCsv, parseDailyData, parseIpStatus, type SndsFeeds } from './snds'

const subject = (text: string): BlacklistSubject => {
  const parsed = parseBlacklistTarget(text)
  if (!parsed.ok) throw new Error(parsed.error)
  return parsed.subject
}

const NO_DNS: BlacklistResolver = {
  resolve4: async () => {
    throw Object.assign(new Error('x'), { code: 'ENOTFOUND' })
  },
  resolveTxt: async () => [],
}

const STATUS = '192.0.2.0,192.0.2.15,Yes,"Blocked by Outlook, see your SNDS page"\r\n198.51.100.7,198.51.100.7,Yes,\r\n\r\n'

const DAILY = [
  '192.0.2.1,2026-12-08 00:00,2026-12-08 23:59,120,100,400,RED,1.2%,2026-12-08 01:00,2026-12-08 02:00,3,mail.example.net,bounce@example.net,',
  '192.0.2.2,2026-12-08 00:00,2026-12-08 23:59,10,10,40,YELLOW,< 0.1%,,,0,mail.example.net,bounce@example.net,',
  '192.0.2.3,2026-12-08 00:00,2026-12-08 23:59,10,10,40,GREEN,< 0.1%,,,0,mail.example.net,bounce@example.net,',
].join('\n')

const feeds = (status = STATUS, daily = DAILY): SndsFeeds => ({ blocked: parseIpStatus(status), daily: parseDailyData(daily) })

describe('parseCsv', () => {
  it('reads quotes, commas inside them, doubled quotes, CRLF and blank lines', () => {
    expect(parseCsv('a,"b, c","say ""hi"""\r\n\r\n  \n d ,e\n')).toEqual([['a', 'b, c', 'say "hi"'], ['d', 'e']])
  })

  it('drops a byte order mark and reads a last line without a newline', () => {
    expect(parseCsv('﻿a,b\nc,d')).toEqual([['a', 'b'], ['c', 'd']])
  })
})

describe('the IP status feed', () => {
  it('reads each blocked range and its comment', () => {
    const feed = parseIpStatus(STATUS)
    expect(feed.ok && feed.data).toEqual([
      { first: ipv4Number('192.0.2.0'), last: ipv4Number('192.0.2.15'), reason: 'Blocked by Outlook, see your SNDS page' },
      { first: ipv4Number('198.51.100.7'), last: ipv4Number('198.51.100.7') },
    ])
  })

  it('takes an empty answer as nothing blocked', () => {
    expect(parseIpStatus('')).toEqual({ ok: true, data: [] })
    expect(parseIpStatus('\r\n\r\n')).toEqual({ ok: true, data: [] })
  })

  it('skips rows that are not ranges, and a range that ends before it starts, but keeps the rest', () => {
    const feed = parseIpStatus('not,an,address\n192.0.2.9,192.0.2.1,Yes,backwards\n203.0.113.5,203.0.113.6,Yes,ok')
    expect(feed.ok && feed.data.map(range => range.reason)).toEqual(['ok'])
  })

  it('reads a row with only the first address, or no comment', () => {
    const feed = parseIpStatus('203.0.113.9')
    expect(feed.ok && feed.data).toEqual([{ first: ipv4Number('203.0.113.9'), last: ipv4Number('203.0.113.9') }])
  })

  it('does not take a page, or text that is no list, for an answer', () => {
    expect(parseIpStatus('<!DOCTYPE html><html><body>Sign in</body></html>').ok).toBe(false)
    expect(parseIpStatus('Invalid key').ok).toBe(false)
  })
})

describe('the daily data feed', () => {
  it('reads the filter result, complaint rate and trap hits for each address', () => {
    const feed = parseDailyData(DAILY)
    expect(feed.ok && feed.data.get('192.0.2.1')).toEqual({ filter: 'red', complaintRate: '1.2%', trapHits: 3 })
    expect(feed.ok && feed.data.get('192.0.2.2')).toEqual({ filter: 'yellow', complaintRate: '< 0.1%', trapHits: 0 })
    expect(feed.ok && feed.data.size).toBe(3)
  })

  it('reads a row with fewer or more columns than expected', () => {
    const feed = parseDailyData('192.0.2.5,a,b,1,1,1,RED\n192.0.2.6,a,b,1,1,1,yellow,"2,5%",,,x,h,m,"a comment, with a comma",extra,more')
    expect(feed.ok && feed.data.get('192.0.2.5')).toEqual({ filter: 'red' })
    expect(feed.ok && feed.data.get('192.0.2.6')).toEqual({ filter: 'yellow', complaintRate: '2,5%', comment: 'a comment, with a comma' })
  })

  it('takes an empty answer as no one sent that day, and a page as not data', () => {
    expect(parseDailyData('')).toEqual({ ok: true, data: new Map() })
    expect(parseDailyData('<html></html>').ok).toBe(false)
    expect(parseDailyData('Nothing for this date').ok).toBe(false)
  })
})

describe('what the three lists say of an address', () => {
  const blocked = blacklistById('snds-blocked')!
  const red = blacklistById('snds-red')!
  const yellow = blacklistById('snds-yellow')!

  it('is listed on the blocklist inside a blocked range, with its comment, at both ends of it', () => {
    expect(askSnds(blocked, '192.0.2.0', feeds())).toEqual({ state: 'listed', reason: 'Blocked by Outlook, see your SNDS page' })
    expect(askSnds(blocked, '192.0.2.15', feeds()).state).toBe('listed')
    expect(askSnds(blocked, '192.0.2.16', feeds())).toEqual({ state: 'clean' })
    expect(askSnds(blocked, '198.51.100.7', feeds())).toEqual({ state: 'listed', reason: 'Outlook is blocking mail from this address' })
  })

  it('is red or yellow by the latest day, with the complaint rate and trap hits in the reason', () => {
    expect(askSnds(red, '192.0.2.1', feeds())).toEqual({ state: 'listed', reason: "Outlook's filter rates it red, complaint rate 1.2%, 3 spam trap hits" })
    expect(askSnds(yellow, '192.0.2.1', feeds())).toEqual({ state: 'clean' })
    expect(askSnds(yellow, '192.0.2.2', feeds())).toEqual({ state: 'listed', reason: "Outlook's filter rates it yellow, complaint rate < 0.1%" })
    expect(askSnds(red, '192.0.2.3', feeds())).toEqual({ state: 'clean' })
  })

  it('is clean when the address is in neither feed', () => {
    for (const list of [blocked, red, yellow]) expect(askSnds(list, '203.0.113.50', feeds())).toEqual({ state: 'clean' })
  })

  it('cannot say when its feed could not be read, and the other feed still answers', () => {
    const half: SndsFeeds = { blocked: parseIpStatus(STATUS), daily: { ok: false, why: 'Microsoft SNDS answered HTTP 500' } }
    expect(askSnds(red, '192.0.2.1', half)).toEqual({ state: 'unknown', why: 'Microsoft SNDS answered HTTP 500' })
    expect(askSnds(blocked, '192.0.2.1', half).state).toBe('listed')
  })
})

describe('the lists in a check', () => {
  it('are in the catalogue as lists of IPv4 addresses read from SNDS, on by default', () => {
    for (const id of ['snds-blocked', 'snds-red', 'snds-yellow']) {
      const list = blacklistById(id)!
      expect(isSndsList(list)).toBe(true)
      expect(list).toMatchObject({ kind: 'ip', ipv6: false, defaultOn: true })
      expect(DEFAULT_BLACKLIST_IDS).toContain(id)
    }
    expect(blacklistById('snds-blocked')!.url).toBe('https://sender.office.com/')
    expect(blacklistById('snds-yellow')!.url).toContain('/snds/')
  })

  it('read as not answering without a key, and a check of only these stays not checked', async () => {
    const lists = listsFor('ip', ['snds-blocked', 'snds-red', 'snds-yellow'])
    const reading = await checkBlacklists(subject('192.0.2.1'), { lists, resolver: NO_DNS })
    expect(reading).toMatchObject({ checked: 0, results: [
      { list: 'snds-blocked', state: 'unanswered', why: 'Needs a Microsoft SNDS key', needsKey: true },
      { list: 'snds-red', state: 'unanswered', why: 'Needs a Microsoft SNDS key', needsKey: true },
      { list: 'snds-yellow', state: 'unanswered', why: 'Needs a Microsoft SNDS key', needsKey: true },
    ], sndsKeyMissing: true, lookup: 'error' })

    const withDns = await checkBlacklists(subject('192.0.2.1'), { lists: listsFor('ip', ['zen', 'snds-red']), resolver: NO_DNS })
    expect(withDns).toEqual({
      checked: 1,
      results: [{ list: 'zen', state: 'clean' }, { list: 'snds-red', state: 'unanswered', why: 'Needs a Microsoft SNDS key', needsKey: true }],
      sndsKeyMissing: true,
      addresses: 1,
    })
  })

  it('say nothing of a key to a domain or an IPv6 address, which they do not take', async () => {
    const lists = listsFor('ip', ['snds-red'])
    expect((await checkBlacklists(subject('2001:db8::1'), { lists, resolver: NO_DNS })).sndsKeyMissing).toBeUndefined()
    expect((await checkBlacklists(subject('example.net'), { lists, resolver: NO_DNS })).sndsKeyMissing).toBeUndefined()
  })

  it('are listed, clean or unchecked from the feeds, with no DNS asked', async () => {
    const lists = listsFor('ip', ['snds-blocked', 'snds-red', 'snds-yellow'])
    const reading = await checkBlacklists(subject('192.0.2.1'), { lists, snds: feeds() })
    expect(reading.checked).toBe(3)
    expect(reading.results.filter(each => each.state === 'listed').map(each => [each.list, each.hits?.[0].codes])).toEqual([['snds-blocked', []], ['snds-red', []]])
    expect(reading.results[1].hits?.[0].reason).toContain('complaint rate 1.2%')
    expect(reading.sndsKeyMissing).toBeUndefined()

    const failed: SndsFeeds = { blocked: { ok: false, why: 'Microsoft SNDS refused the key (HTTP 403)' }, daily: { ok: false, why: 'Microsoft SNDS could not be reached' } }
    const unknown = await checkBlacklists(subject('203.0.113.1'), { lists, snds: failed })
    expect(unknown.results.filter(each => each.state === 'unanswered').map(each => each.list)).toEqual(['snds-blocked', 'snds-red', 'snds-yellow'])
    expect(unknown).toMatchObject({ checked: 0, lookup: 'error' })
  })

  it('check every address of a range against the feeds, naming the address', async () => {
    const reading = await checkBlacklists(subject('192.0.2.0/28'), { lists: listsFor('ip', ['snds-blocked', 'snds-red']), snds: feeds() })
    const blocked = reading.results.find(each => each.list === 'snds-blocked')?.hits ?? []
    expect(blocked).toHaveLength(16)
    expect(blocked[0].address).toBe('192.0.2.0')
    expect(reading.results.find(each => each.list === 'snds-red')?.hits?.[0].address).toBe('192.0.2.1')
    expect(reading.addresses).toBe(16)
  })

  it('count a list as clean when the address is not in the feeds', async () => {
    const reading = await checkBlacklists(subject('203.0.113.9'), { lists: listsFor('ip', ['snds-red']), snds: feeds() })
    expect(reading).toEqual({ checked: 1, results: [{ list: 'snds-red', state: 'clean' }], addresses: 1 })
  })
})
