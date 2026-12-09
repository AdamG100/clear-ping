import { describe, expect, it, vi } from 'vitest'
import { parseBlacklistTarget, type BlacklistSubject } from './address'
import { blacklistById, isSndsList, listsFor } from './lists'
import { MAX_IN_FLIGHT, checkBlacklists, readAnswers, type BlacklistResolver } from './lookup'

const subject = (text: string): BlacklistSubject => {
  const parsed = parseBlacklistTarget(text)
  if (!parsed.ok) throw new Error(parsed.error)
  return parsed.subject
}

const failure = (code: string) => Object.assign(new Error(code), { code })

/** A resolver that answers from a table of names, and says "no such name" for the rest. */
function resolverOf(a: Record<string, string[] | Error>, txt: Record<string, string[][]> = {}): BlacklistResolver & { asked: string[] } {
  const asked: string[] = []
  return {
    asked,
    resolve4: async name => {
      asked.push(name)
      const answer = a[name]
      if (answer instanceof Error) throw answer
      if (!answer) throw failure('ENOTFOUND')
      return answer
    },
    resolveTxt: async name => {
      if (!txt[name]) throw failure('ENODATA')
      return txt[name]
    },
  }
}

const ZEN = [blacklistById('zen')!]
const result = (reading: Awaited<ReturnType<typeof checkBlacklists>>, id: string) => reading.results.find(each => each.list === id)

describe('checkBlacklists', () => {
  it('asks the octets backwards in front of the zone, and a name that is not there is clean', async () => {
    const resolver = resolverOf({})
    const reading = await checkBlacklists(subject('192.0.2.1'), { lists: ZEN, resolver })
    expect(resolver.asked).toEqual(['1.2.0.192.zen.spamhaus.org'])
    expect(reading).toEqual({ checked: 1, results: [{ list: 'zen', state: 'clean' }], addresses: 1 })
  })

  it('is listed on an answer in 127.0.0.0/8, with the codes, what they mean and the reason', async () => {
    const resolver = resolverOf(
      { '2.0.0.127.zen.spamhaus.org': ['127.0.0.2', '127.0.0.4'] },
      { '2.0.0.127.zen.spamhaus.org': [['https://example.net/sbl/', '1']] }
    )
    const reading = await checkBlacklists(subject('127.0.0.2'), { lists: ZEN, resolver })
    expect(reading.results).toEqual([
      {
        list: 'zen',
        state: 'listed',
        hits: [
          {
            address: '127.0.0.2',
            codes: ['127.0.0.2', '127.0.0.4'],
            meaning: ['Spamhaus SBL: a source of spam', 'Exploited machine (XBL)'],
            reason: 'https://example.net/sbl/1',
          },
        ],
      },
    ])
    expect(reading.checked).toBe(1)
    expect(reading.lookup).toBeUndefined()
  })

  it('is still listed when the reason cannot be had', async () => {
    const reading = await checkBlacklists(subject('127.0.0.2'), { lists: ZEN, resolver: resolverOf({ '2.0.0.127.zen.spamhaus.org': ['127.0.0.2'] }) })
    expect(result(reading, 'zen')?.hits).toHaveLength(1)
    expect(result(reading, 'zen')?.hits?.[0].reason).toBeUndefined()
  })

  it('does not count Spamhaus refusing a public resolver as listed', async () => {
    for (const code of ['127.255.255.252', '127.255.255.254', '127.255.255.255']) {
      const reading = await checkBlacklists(subject('192.0.2.1'), { lists: ZEN, resolver: resolverOf({ '1.2.0.192.zen.spamhaus.org': [code] }) })
      expect(reading.results).toEqual([{ list: 'zen', state: 'unanswered', why: expect.stringContaining('DQS key') }])
      expect(reading.checked).toBe(0)
      expect(reading.lookup).toBe('error')
    }
  })

  it('does not count a failure, a refusal, a timeout or an answer outside 127.0.0.0/8 as listed', async () => {
    for (const [answer, why] of [
      [failure('ESERVFAIL'), 'failed'],
      [failure('EREFUSED'), 'refused'],
      [failure('ETIMEOUT'), 'in time'],
      [['192.0.2.9'], 'not a listing code'],
    ] as const) {
      const reading = await checkBlacklists(subject('192.0.2.1'), { lists: ZEN, resolver: resolverOf({ '1.2.0.192.zen.spamhaus.org': answer as string[] | Error }) })
      expect(reading.results[0]).toMatchObject({ state: 'unanswered', why: expect.stringContaining(why) })
    }
  })

  it('holds a result for every list asked, and counts those that answered', async () => {
    const lists = [blacklistById('zen')!, blacklistById('barracuda')!, blacklistById('spamcop')!]
    const resolver = resolverOf({ '1.2.0.192.zen.spamhaus.org': failure('ETIMEOUT'), '1.2.0.192.bl.spamcop.net': ['127.0.0.2'] })
    const reading = await checkBlacklists(subject('192.0.2.1'), { lists, resolver })
    expect(reading.checked).toBe(2)
    expect(reading.results.map(each => [each.list, each.state])).toEqual([['zen', 'unanswered'], ['barracuda', 'clean'], ['spamcop', 'listed']])
    expect(reading.lookup).toBeUndefined()
  })

  it('asks Spamhaus at the zone a DQS key gives', async () => {
    const resolver = resolverOf({ '1.2.0.192.key123.zen.dq.spamhaus.net': ['127.0.0.2'] })
    const reading = await checkBlacklists(subject('192.0.2.1'), { lists: ZEN, dqsKey: 'key123', resolver })
    expect(resolver.asked).toEqual(['1.2.0.192.key123.zen.dq.spamhaus.net'])
    expect(result(reading, 'zen')?.state).toBe('listed')
  })

  it('asks a domain as itself in front of the zone, of the lists of domains only', async () => {
    const resolver = resolverOf({ 'bad.example.net.dbl.spamhaus.org': ['127.0.1.2'] })
    const reading = await checkBlacklists(subject('bad.example.net'), { lists: [...ZEN, blacklistById('dbl')!], resolver })
    expect(resolver.asked).toEqual(['bad.example.net.dbl.spamhaus.org'])
    expect(reading.results).toEqual([{ list: 'dbl', state: 'listed', hits: [{ address: 'bad.example.net', codes: ['127.0.1.2'], meaning: ['Spam domain'] }] }])
  })

  it('asks addresses of the lists of addresses and domains of the lists of domains, for a mix', async () => {
    const resolver = resolverOf({ '3.2.0.192.zen.spamhaus.org': ['127.0.0.2'], 'example.net.dbl.spamhaus.org': ['127.0.1.2'] })
    const reading = await checkBlacklists(subject('192.0.2.3, 198.51.100.7, example.net'), { lists: [...ZEN, blacklistById('dbl')!], resolver })
    expect(resolver.asked.sort()).toEqual(['7.100.51.198.zen.spamhaus.org', '3.2.0.192.zen.spamhaus.org', 'example.net.dbl.spamhaus.org'].sort())
    expect(result(reading, 'zen')?.hits?.map(hit => hit.address)).toEqual(['192.0.2.3'])
    expect(result(reading, 'dbl')?.hits?.map(hit => hit.address)).toEqual(['example.net'])
    expect(reading.addresses).toBe(3)
  })

  it('treats the answer for IP queries on the domain list as a refusal', async () => {
    const reading = await checkBlacklists(subject('example.net'), { lists: [blacklistById('dbl')!], resolver: resolverOf({ 'example.net.dbl.spamhaus.org': ['127.0.1.255'] }) })
    expect(reading.results[0].state).toBe('unanswered')
  })

  it('asks an IPv6 address nibble by nibble, and only of the lists that take them', async () => {
    const resolver = resolverOf({})
    const reading = await checkBlacklists(subject('2001:db8::1'), { lists: [blacklistById('zen')!, blacklistById('barracuda')!], resolver })
    expect(resolver.asked).toEqual(['1.0.0.0.0.0.0.0.0.0.0.0.0.0.0.0.0.0.0.0.0.0.0.0.8.b.d.0.1.0.0.2.zen.spamhaus.org'])
    expect(reading.checked).toBe(1)
    expect(reading.results.map(each => each.list)).toEqual(['zen'])
  })

  it('knows nothing when no list can take what was asked', async () => {
    const reading = await checkBlacklists(subject('2001:db8::1'), { lists: [blacklistById('barracuda')!], resolver: resolverOf({}) })
    expect(reading).toMatchObject({ checked: 0, results: [], lookup: 'error' })
  })

  it('says which address of a range is listed', async () => {
    const resolver = resolverOf({ '3.2.0.192.bl.spamcop.net': ['127.0.0.2'] })
    const reading = await checkBlacklists(subject('192.0.2.1-192.0.2.4'), { lists: [blacklistById('spamcop')!], resolver })
    expect(reading.addresses).toBe(4)
    expect(reading.results).toEqual([{ list: 'spamcop', state: 'listed', hits: [expect.objectContaining({ address: '192.0.2.3' })] }])
  })

  it('keeps the first 50 addresses a list has, and how many it has in all', async () => {
    const answers: Record<string, string[]> = {}
    for (let last = 0; last < 100; last++) answers[`${last}.2.0.192.bl.spamcop.net`] = ['127.0.0.2']
    const reading = await checkBlacklists(subject('192.0.2.0/25'), { lists: [blacklistById('spamcop')!], resolver: resolverOf(answers) })
    expect(result(reading, 'spamcop')?.hits).toHaveLength(50)
    expect(result(reading, 'spamcop')?.hitCount).toBe(100)
  })

  it('gives up on a list that fails three times running, and does not ask it the rest of a range', async () => {
    const resolver = resolverOf({})
    resolver.resolve4 = vi.fn(async () => { throw failure('ETIMEOUT') })
    const reading = await checkBlacklists(subject('192.0.2.0/24'), { lists: [blacklistById('spamcop')!], resolver })
    expect(resolver.resolve4).toHaveBeenCalledTimes(3)
    expect(reading.results).toHaveLength(1)
    expect(reading.lookup).toBe('error')
  })

  it('asks no more than MAX_IN_FLIGHT lists at once', async () => {
    let running = 0
    let most = 0
    const resolver: BlacklistResolver = {
      resolve4: async () => {
        running++
        most = Math.max(most, running)
        await new Promise(resolve => setTimeout(resolve, 2))
        running--
        throw failure('ENOTFOUND')
      },
      resolveTxt: async () => [],
    }
    const lists = listsFor('ip').filter(list => !isSndsList(list))
    expect(lists.length).toBeGreaterThan(MAX_IN_FLIGHT)
    const reading = await checkBlacklists(subject('192.0.2.1'), { lists, resolver })
    expect(most).toBeLessThanOrEqual(MAX_IN_FLIGHT)
    expect(most).toBeGreaterThan(1)
    expect(reading.checked).toBe(lists.length)
  })

  it('keeps the lists in the order of the catalogue', async () => {
    const lists = [blacklistById('spamcop')!, blacklistById('zen')!]
    const resolver = resolverOf({ '2.0.0.127.zen.spamhaus.org': ['127.0.0.2'], '2.0.0.127.bl.spamcop.net': ['127.0.0.2'] })
    const reading = await checkBlacklists(subject('127.0.0.2'), { lists, resolver })
    expect(reading.results.map(each => each.list)).toEqual(['spamcop', 'zen'])
  })
})

describe('readAnswers', () => {
  it('reads URIBL answering 127.0.0.1 as being blocked, not listed', () => {
    expect(readAnswers(blacklistById('uribl-black')!, ['127.0.0.1']).state).toBe('unknown')
    expect(readAnswers(blacklistById('uribl-black')!, ['127.0.0.2'])).toEqual({ state: 'listed', codes: ['127.0.0.2'] })
  })
})

describe('HostKarma', () => {
  it('lists only for 127.0.0.2: a whitelist answer is clean', () => {
    const list = blacklistById('hostkarma')!
    expect(readAnswers(list, ['127.0.0.1']).state).toBe('clean')
    expect(readAnswers(list, ['127.0.0.5']).state).toBe('clean')
    expect(readAnswers(list, ['127.0.0.2'])).toEqual({ state: 'listed', codes: ['127.0.0.2'] })
  })
})
