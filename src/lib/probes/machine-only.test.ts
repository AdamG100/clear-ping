import dns from 'node:dns'
import net from 'node:net'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'

/** `inside.example` leads to the metadata address, for every way of looking it up. */
vi.mock('dns/promises', async original => {
  const real = await original<typeof import('node:dns/promises')>()
  const lookup = async (name: string, options: object) =>
    name === 'inside.example' ? [{ address: '169.254.169.254', family: 4 }] : real.lookup(name, options)
  return { ...real, lookup, default: { ...real, lookup } }
})

const { executeTcpProbe } = await import('./tcp')
const { executeGameProbe } = await import('./game')
const { guardedLookup } = await import('./resolve')

const once = { count: 1, timeout: 500, interval: 0 }

describe('an address only this machine reaches', () => {
  let server: net.Server
  let port: number
  beforeAll(async () => {
    server = net.createServer(socket => socket.on('error', () => {}))
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
    port = (server.address() as net.AddressInfo).port
  })
  afterAll(() => { server.close() })
  afterEach(() => { vi.restoreAllMocks() })

  it('is not connected to by a TCP or a game monitor, written out or behind a name', async () => {
    for (const host of ['169.254.169.254', 'fe80::1', '::ffff:169.254.169.254', 'inside.example']) {
      expect((await executeTcpProbe('t', host, { port: 80, ...once })).errorMessage, host).toContain('link-local')
      expect((await executeGameProbe('t', host, { port: 80, query: 'source', ...once })).errorMessage, host).toContain('link-local')
    }
  })

  it('leaves any other address as it was', async () => {
    expect(await executeTcpProbe('t', '127.0.0.1', { port, ...once })).toMatchObject({ success: true })
  })

  it('stops a socket that looks a name up for itself, however it asks', async () => {
    const answers = (address: string) =>
      vi.spyOn(dns, 'lookup').mockImplementation(((_: string, __: object, done: (error: null, found: object[]) => void) => done(null, [{ address, family: 4 }])) as unknown as typeof dns.lookup)
    const ask = (all: boolean) =>
      new Promise<unknown[]>(resolve => guardedLookup('name.example', { all }, (...given) => resolve(given)))

    answers('169.254.169.254')
    for (const all of [true, false]) expect(String((await ask(all))[0])).toContain('link-local')
    vi.restoreAllMocks()
    answers('192.0.2.9')
    expect(await ask(true)).toEqual([null, [{ address: '192.0.2.9', family: 4 }]])
    expect(await ask(false)).toEqual([null, '192.0.2.9', 4])
  })
})
