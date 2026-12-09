import { describe, expect, it } from 'vitest'
import { BLACKLISTS, DEFAULT_BLACKLIST_IDS, blacklistById, isDefaultChoice, listsFor, meaningOf, zoneFor } from './lists'

describe('the catalogue', () => {
  it('has a unique id for each list, and a unique zone within a kind', () => {
    expect(new Set(BLACKLISTS.map(list => list.id)).size).toBe(BLACKLISTS.length)
    for (const kind of ['ip', 'domain'] as const) {
      const zones = BLACKLISTS.filter(list => list.kind === kind).map(list => list.zone)
      expect(new Set(zones).size).toBe(zones.length)
    }
  })

  it('has lists of both kinds, each with where to ask for removal', () => {
    expect(BLACKLISTS.some(list => list.kind === 'ip')).toBe(true)
    expect(BLACKLISTS.some(list => list.kind === 'domain')).toBe(true)
    for (const list of BLACKLISTS) expect(list.url).toMatch(/^https?:\/\//)
  })

  it('leaves out the lists of whole networks and the narrow ones to begin with', () => {
    for (const id of ['uceprotect-2', 'uceprotect-3', 'torexit', 'uribl-red']) expect(DEFAULT_BLACKLIST_IDS).not.toContain(id)
    for (const id of ['zen', 'uceprotect-1', 'dbl', 'surbl']) expect(DEFAULT_BLACKLIST_IDS).toContain(id)
  })
})

describe('choosing lists', () => {
  it('asks the usual ones of the kind unless told which', () => {
    expect(listsFor('domain').every(list => list.kind === 'domain' && list.defaultOn)).toBe(true)
    expect(listsFor('ip', ['zen', 'dbl']).map(list => list.id)).toEqual(['zen'])
  })

  it('knows the usual choice, whatever else is ticked of the other kind', () => {
    expect(isDefaultChoice('ip', DEFAULT_BLACKLIST_IDS)).toBe(true)
    expect(isDefaultChoice('ip', [...DEFAULT_BLACKLIST_IDS, 'dbl-not-a-list'])).toBe(true)
    expect(isDefaultChoice('ip', DEFAULT_BLACKLIST_IDS.filter(id => id !== 'zen'))).toBe(false)
    expect(isDefaultChoice('ip', [...DEFAULT_BLACKLIST_IDS, 'torexit'])).toBe(false)
  })
})

describe('Spamhaus with a DQS key', () => {
  it('is asked at the zone the key gives', () => {
    expect(zoneFor(blacklistById('zen')!, 'abc123')).toBe('abc123.zen.dq.spamhaus.net')
    expect(zoneFor(blacklistById('dbl')!, 'abc123')).toBe('abc123.dbl.dq.spamhaus.net')
    expect(zoneFor(blacklistById('zen')!)).toBe('zen.spamhaus.org')
    expect(zoneFor(blacklistById('barracuda')!, 'abc123')).toBe('b.barracudacentral.org')
  })
})

describe('what the codes mean', () => {
  it('says it for Spamhaus ZEN and DBL', () => {
    expect(meaningOf(blacklistById('zen')!, ['127.0.0.2', '127.0.0.4'])).toEqual(['Spamhaus SBL: a source of spam', 'Exploited machine (XBL)'])
    expect(meaningOf(blacklistById('dbl')!, ['127.0.1.4'])).toEqual(['Phishing domain'])
  })

  it('reads SURBL and URIBL as the sum of the lists', () => {
    expect(meaningOf(blacklistById('surbl')!, ['127.0.0.24'])).toEqual(['Phishing', 'Malware'])
    expect(meaningOf(blacklistById('uribl-black')!, ['127.0.0.2'])).toEqual(['Black list'])
  })

  it('says nothing for a list that does not say', () => {
    expect(meaningOf(blacklistById('barracuda')!, ['127.0.0.2'])).toEqual([])
  })
})

describe('the catalogue of lists', () => {
  it('keeps the ids stored choices point at', () => {
    for (const id of ['zen', 'barracuda', 'spamcop', 'uceprotect-1', 'dbl', 'surbl', 'fmb', 'snds-red']) expect(blacklistById(id)).toBeDefined()
  })

  it('has the parts of Spamhaus ZEN, off, and HostKarma, which lists only for 127.0.0.2', () => {
    for (const id of ['sbl', 'xbl', 'pbl', 'hostkarma']) expect(DEFAULT_BLACKLIST_IDS).not.toContain(id)
    expect(blacklistById('hostkarma')!.listedCodes).toEqual(['127.0.0.2'])
    expect(blacklistById('hostkarma-domain')!.kind).toBe('domain')
  })

  it('does not hold the lists that are left out', () => {
    const zones = BLACKLISTS.map(list => list.zone)
    for (const zone of ['cbl.abuseat.org', 'ips.backscatterer.org', 'dnsbl.net.ua', 'rbl2.triumf.ca']) expect(zones).not.toContain(zone)
  })
})
