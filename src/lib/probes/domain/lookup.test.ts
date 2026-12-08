import { beforeEach, describe, expect, it, vi } from 'vitest'
import { BOOTSTRAP, EXAMPLE_COM, EXAMPLE_DE, EXAMPLE_ORG } from '../../__fixtures__/rdap-responses'
import { candidatesFor, forgetBootstrap, hasRdapService, lookUpDomain } from './lookup'

type Answer = { status: number; body?: unknown; location?: string } | Error

/** A registry that answers each address with what it is told, and keeps what it was asked. */
function registry(answers: Record<string, Answer>) {
  const asked: string[] = []
  const fetchImpl = vi.fn(async (url: string | URL | Request) => {
    const address = String(url)
    asked.push(address)
    const answer = answers[address]
    if (!answer) return new Response('', { status: 404 })
    if (answer instanceof Error) throw answer
    return new Response(answer.body === undefined ? '' : JSON.stringify(answer.body), {
      status: answer.status,
      headers: answer.location ? { location: answer.location } : {},
    })
  }) as unknown as typeof fetch
  return { fetchImpl, asked }
}

const IANA = 'https://data.iana.org/rdap/dns.json'
const environment = (answers: Record<string, Answer>) => ({ ...registry(answers), checkAddress: async () => null })

beforeEach(() => forgetBootstrap())

describe('candidatesFor', () => {
  it('is the name, then each name above it that is still more than an ending', () => {
    expect(candidatesFor('example.com')).toEqual(['example.com'])
    expect(candidatesFor('www.example.co.uk')).toEqual(['www.example.co.uk', 'example.co.uk', 'co.uk'])
    expect(candidatesFor('a.b.c.d.example.com')).toHaveLength(4)
  })
})

describe('lookUpDomain', () => {
  it('asks the registry IANA names for the ending, and reads its answer', async () => {
    const { fetchImpl, asked } = registry({
      [IANA]: { status: 200, body: BOOTSTRAP },
      'https://rdap.verisign.com/com/v1/domain/example.com': { status: 200, body: EXAMPLE_COM },
    })
    const found = await lookUpDomain('example.com', { fetchImpl, checkAddress: async () => null })
    expect(found).toMatchObject({ state: 'registered', record: { expiresAt: Date.UTC(2027, 7, 13, 4) } })
    expect(asked).toEqual([IANA, 'https://rdap.verisign.com/com/v1/domain/example.com'])
  })

  it('keeps IANA\'s file for a day, and asks it once', async () => {
    const { fetchImpl, asked } = registry({
      [IANA]: { status: 200, body: BOOTSTRAP },
      'https://rdap.publicinterestregistry.org/rdap/domain/example.org': { status: 200, body: EXAMPLE_ORG },
      'https://rdap.verisign.com/com/v1/domain/example.com': { status: 200, body: EXAMPLE_COM },
    })
    const env = { fetchImpl, checkAddress: async () => null }
    await lookUpDomain('example.org', env)
    await lookUpDomain('example.com', env)
    expect(asked.filter(address => address === IANA)).toHaveLength(1)
  })

  it('asks again after a day, and goes on with the old file if IANA cannot be reached', async () => {
    let at = 1_000_000
    const first = registry({ [IANA]: { status: 200, body: BOOTSTRAP }, 'https://rdap.verisign.com/com/v1/domain/example.com': { status: 200, body: EXAMPLE_COM } })
    await lookUpDomain('example.com', { fetchImpl: first.fetchImpl, checkAddress: async () => null, now: () => at })
    at += 25 * 3600 * 1000
    const later = registry({ [IANA]: new Error('connect ETIMEDOUT'), 'https://rdap.verisign.com/com/v1/domain/example.com': { status: 200, body: EXAMPLE_COM } })
    const found = await lookUpDomain('example.com', { fetchImpl: later.fetchImpl, checkAddress: async () => null, now: () => at })
    expect(later.asked[0]).toBe(IANA)
    expect(found.state).toBe('registered')
  })

  it('says a top-level domain without a registry service cannot be looked up', async () => {
    const { fetchImpl, asked } = registry({ [IANA]: { status: 200, body: BOOTSTRAP }, 'https://rdap.denic.de/domain/example.de': { status: 200, body: EXAMPLE_DE } })
    expect(await lookUpDomain('example.de', { fetchImpl, checkAddress: async () => null })).toEqual({ state: 'unsupported', suffix: 'de' })
    // And did not ask anyone about the domain itself.
    expect(asked).toEqual([IANA])
  })

  it('looks a name below a domain up under the domain above it', async () => {
    const { fetchImpl, asked } = registry({
      [IANA]: { status: 200, body: BOOTSTRAP },
      'https://rdap.verisign.com/com/v1/domain/example.com': { status: 200, body: EXAMPLE_COM },
    })
    const found = await lookUpDomain('www.shop.example.com', { fetchImpl, checkAddress: async () => null })
    expect(found).toMatchObject({ state: 'registered', record: { name: 'EXAMPLE.COM' } })
    expect(asked.slice(1)).toEqual([
      'https://rdap.verisign.com/com/v1/domain/www.shop.example.com',
      'https://rdap.verisign.com/com/v1/domain/shop.example.com',
      'https://rdap.verisign.com/com/v1/domain/example.com',
    ])
  })

  it('goes on to the name above when a registry calls a subdomain a bad request, as Public Interest Registry does', async () => {
    const { fetchImpl, asked } = registry({
      [IANA]: { status: 200, body: BOOTSTRAP },
      'https://rdap.publicinterestregistry.org/rdap/domain/www.example.org': { status: 400 },
      'https://rdap.publicinterestregistry.org/rdap/domain/example.org': { status: 200, body: EXAMPLE_ORG },
    })
    expect(await lookUpDomain('www.example.org', { fetchImpl, checkAddress: async () => null })).toMatchObject({ state: 'registered', record: { registrar: 'ICANN' } })
    expect(asked).toHaveLength(3)
  })

  it('says a domain nobody has registered is not registered', async () => {
    const { fetchImpl } = registry({ [IANA]: { status: 200, body: BOOTSTRAP } })
    expect(await lookUpDomain('no-such-name.example.net', { fetchImpl, checkAddress: async () => null })).toEqual({ state: 'unregistered', name: 'no-such-name.example.net' })
  })

  it('does not take a registry that is busy, or broken, for a domain that is gone', async () => {
    for (const status of [429, 500, 503]) {
      forgetBootstrap()
      const { fetchImpl } = registry({ [IANA]: { status: 200, body: BOOTSTRAP }, 'https://rdap.verisign.com/com/v1/domain/example.com': { status } })
      expect(await lookUpDomain('example.com', { fetchImpl, checkAddress: async () => null })).toMatchObject({ state: 'error' })
    }
  })

  it('reports a registry that cannot be reached as a failed lookup', async () => {
    const { fetchImpl } = registry({ [IANA]: { status: 200, body: BOOTSTRAP }, 'https://rdap.verisign.com/com/v1/domain/example.com': new Error('getaddrinfo ENOTFOUND') })
    expect(await lookUpDomain('example.com', { fetchImpl, checkAddress: async () => null })).toMatchObject({ state: 'error', message: expect.stringContaining('ENOTFOUND') })
  })

  it('says so when IANA cannot be reached and nothing is remembered', async () => {
    const { fetchImpl } = registry({ [IANA]: new Error('offline') })
    expect(await lookUpDomain('example.com', { fetchImpl, checkAddress: async () => null })).toMatchObject({ state: 'error', message: expect.stringContaining('IANA') })
  })

  it('follows a redirect to another registry server, and no further than three', async () => {
    const url = 'https://rdap.verisign.com/com/v1/domain/example.com'
    const { fetchImpl, asked } = registry({
      [IANA]: { status: 200, body: BOOTSTRAP },
      [url]: { status: 302, location: 'https://rdap.example.net/moved' },
      'https://rdap.example.net/moved': { status: 200, body: EXAMPLE_COM },
    })
    expect(await lookUpDomain('example.com', { fetchImpl, checkAddress: async () => null })).toMatchObject({ state: 'registered' })
    expect(asked).toContain('https://rdap.example.net/moved')

    forgetBootstrap()
    const loop = registry({ [IANA]: { status: 200, body: BOOTSTRAP }, [url]: { status: 302, location: url } })
    expect(await lookUpDomain('example.com', { fetchImpl: loop.fetchImpl, checkAddress: async () => null })).toMatchObject({ state: 'error', message: 'A registry redirected too many times' })
  })

  it('does not follow a redirect to somewhere that is not https, or not on the internet', async () => {
    const url = 'https://rdap.verisign.com/com/v1/domain/example.com'
    const plain = registry({ [IANA]: { status: 200, body: BOOTSTRAP }, [url]: { status: 302, location: 'http://rdap.example.net/moved' } })
    expect(await lookUpDomain('example.com', { fetchImpl: plain.fetchImpl, checkAddress: async () => null })).toMatchObject({ state: 'error', message: expect.stringContaining('not https') })

    forgetBootstrap()
    const inside = registry({ [IANA]: { status: 200, body: BOOTSTRAP }, [url]: { status: 302, location: 'https://metadata.internal/latest' } })
    const found = await lookUpDomain('example.com', { fetchImpl: inside.fetchImpl, checkAddress: async host => (host === 'metadata.internal' ? 'not a server on the internet' : null) })
    expect(found).toMatchObject({ state: 'error', message: 'not a server on the internet' })
    expect(inside.asked).not.toContain('https://metadata.internal/latest')
  })

  it('does not take an answer that is not a domain for one', async () => {
    const { fetchImpl } = registry({ [IANA]: { status: 200, body: BOOTSTRAP }, 'https://rdap.verisign.com/com/v1/domain/example.com': { status: 200, body: { objectClassName: 'nameserver' } } })
    expect(await lookUpDomain('example.com', { fetchImpl, checkAddress: async () => null })).toMatchObject({ state: 'error' })
  })

  it('does not look up what is not a domain name', async () => {
    expect(await lookUpDomain('localhost', environment({}))).toMatchObject({ state: 'error' })
  })
})

describe('hasRdapService', () => {
  it('says whether the ending has a registry service, without asking about the domain', async () => {
    const { fetchImpl, asked } = registry({ [IANA]: { status: 200, body: BOOTSTRAP } })
    const env = { fetchImpl, checkAddress: async () => null }
    expect(await hasRdapService('example.com', env)).toEqual({ suffix: 'com', supported: true })
    expect(await hasRdapService('example.de', env)).toEqual({ suffix: 'de', supported: false })
    expect(asked).toEqual([IANA])
  })

  it('does not say either way when IANA cannot be had', async () => {
    const { fetchImpl } = registry({ [IANA]: new Error('offline') })
    expect(await hasRdapService('example.com', { fetchImpl, checkAddress: async () => null })).toEqual({ suffix: 'com', supported: null })
  })
})

describe('endings IANA leaves out', () => {
  const ZA = 'https://whois.registry.net.za/rdap/domain/'
  const EXAMPLE_CO_ZA = { ...EXAMPLE_COM, ldhName: 'example.co.za', unicodeName: undefined }

  it('asks the .za second-level registry, which IANA does not list', async () => {
    const environment_ = environment({
      [IANA]: { status: 200, body: BOOTSTRAP },
      [`${ZA}example.co.za`]: { status: 200, body: EXAMPLE_CO_ZA },
    })
    const found = await lookUpDomain('www.example.co.za', environment_)
    expect(found).toMatchObject({ state: 'registered', record: { name: 'example.co.za' } })
    expect(environment_.asked).toContain(`${ZA}www.example.co.za`)
  })

  it('counts .za second-level names as ones that can be looked up, and .za alone as not', async () => {
    const answers = { [IANA]: { status: 200, body: BOOTSTRAP } }
    expect(await hasRdapService('example.org.za', environment(answers))).toEqual({ suffix: 'za', supported: true })
    expect(await hasRdapService('example.gov.za', environment(answers))).toEqual({ suffix: 'za', supported: false })
  })
})
