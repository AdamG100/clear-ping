import { beforeEach, describe, expect, it, vi } from 'vitest'
import { BOOTSTRAP, EXAMPLE_CO_UK, EXAMPLE_COM, EXAMPLE_DE } from '../__fixtures__/rdap-responses'
import { executeDomainProbe, isNotRecorded } from './domain'
import { forgetBootstrap } from './domain/lookup'

const IANA = 'https://data.iana.org/rdap/dns.json'

function registry(answers: Record<string, { status: number; body?: unknown } | Error>) {
  const fetchImpl = vi.fn(async (url: string | URL | Request) => {
    const answer = answers[String(url)]
    if (!answer) return new Response('', { status: 404 })
    if (answer instanceof Error) throw answer
    return new Response(answer.body === undefined ? '' : JSON.stringify(answer.body), { status: answer.status })
  }) as unknown as typeof fetch
  return { fetchImpl, checkAddress: async () => null }
}

const at = (year: number, month: number, day: number) => () => Date.UTC(year, month - 1, day)
const COM = 'https://rdap.verisign.com/com/v1/domain/example.com'

beforeEach(() => forgetBootstrap())

describe('executeDomainProbe', () => {
  it('is up while the domain is registered, with the days left and the registrar', async () => {
    const result = await executeDomainProbe('t', 'example.com', { ...registry({ [IANA]: { status: 200, body: BOOTSTRAP }, [COM]: { status: 200, body: EXAMPLE_COM } }), now: at(2026, 12, 7) })
    expect(result).toMatchObject({ success: true, latency: null, packetLoss: 0 })
    expect(result.details?.domain).toMatchObject({
      name: 'example.com',
      expiresAt: Date.UTC(2027, 7, 13, 4),
      registrar: 'RESERVED-Internet Assigned Numbers Authority',
    })
    // From 7 December 2026 to 13 August 2027, at four in the morning.
    expect(result.details?.domain?.daysLeft).toBeCloseTo(249.2, 1)
    expect(isNotRecorded(result)).toBe(false)
  })

  it('is down, and says since when, once the registration has run out', async () => {
    const result = await executeDomainProbe('t', 'example.com', { ...registry({ [IANA]: { status: 200, body: BOOTSTRAP }, [COM]: { status: 200, body: EXAMPLE_COM } }), now: at(2027, 9, 1) })
    expect(result).toMatchObject({ success: false, errorMessage: 'The domain example.com expired 18 days ago (on 2027-08-13)' })
    expect(result.details?.domain?.daysLeft).toBeLessThan(0)
    expect(isNotRecorded(result)).toBe(false)
  })

  it('is down when no registration is found', async () => {
    const result = await executeDomainProbe('t', 'gone.example.net', { ...registry({ [IANA]: { status: 200, body: BOOTSTRAP } }), now: at(2026, 12, 7) })
    expect(result).toMatchObject({ success: false, errorMessage: expect.stringContaining('No registration was found for gone.example.net') })
    expect(isNotRecorded(result)).toBe(false)
  })

  it('is up for a registry that does not say when it expires, with no days left to alert on', async () => {
    const result = await executeDomainProbe('t', 'example.co.uk', {
      ...registry({ [IANA]: { status: 200, body: BOOTSTRAP }, 'https://rdap.nominet.uk/uk/domain/example.co.uk': { status: 200, body: EXAMPLE_CO_UK } }),
      now: at(2026, 12, 7),
    })
    expect(result.success).toBe(true)
    expect(result.details?.domain?.expiresAt).toBeUndefined()
    expect(result.details?.domain?.registrar).toBe('Nominet UK')
  })

  it("is neither up nor down for an ending with no RDAP service, and is not kept", async () => {
    const result = await executeDomainProbe('t', 'example.de', { ...registry({ [IANA]: { status: 200, body: BOOTSTRAP }, 'https://rdap.denic.de/domain/example.de': { status: 200, body: EXAMPLE_DE } }) })
    expect(result.errorMessage).toBe('.de has no RDAP service, so example.de cannot be looked up')
    expect(result.details?.domain?.lookup).toBe('unsupported')
    expect(isNotRecorded(result)).toBe(true)
  })

  it('is not kept when the registry could not be asked, rather than saying the domain is down', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {})
    const result = await executeDomainProbe('t', 'example.com', registry({ [IANA]: { status: 200, body: BOOTSTRAP }, [COM]: { status: 503 } }))
    expect(result.errorMessage).toMatch(/^The lookup failed/)
    expect(isNotRecorded(result)).toBe(true)
  })

  it('does not look up what is not a domain name', async () => {
    expect(await executeDomainProbe('t', '192.0.2.1', registry({}))).toMatchObject({ success: false, errorMessage: '192.0.2.1 is not a domain name' })
    expect(await executeDomainProbe('t', 'localhost', registry({}))).toMatchObject({ success: false })
  })
})
