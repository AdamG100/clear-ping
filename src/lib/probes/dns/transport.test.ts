import http from 'node:http'
import http2 from 'node:http2'
import net from 'node:net'
import tls from 'node:tls'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ConnectionLost, openResolverSession, reconnecting, type Link } from './transport'

const REPLY = Buffer.from('reply')
const QUESTION = Buffer.from('question')

/** A link that answers the given way for each question it is asked, in turn. */
function fakeLink(answers: Array<'reply' | 'lost' | 'timeout'>): Link & { closed: boolean } {
  let closed = false
  const link = {
    get closed() { return closed },
    usable: () => !closed,
    exchange: vi.fn(async () => {
      const answer = answers.shift() ?? 'reply'
      if (answer === 'lost') {
        closed = true
        throw new ConnectionLost('Resolver closed the connection')
      }
      if (answer === 'timeout') throw new Error('No answer within 5000ms')
      return REPLY
    }),
    close: () => { closed = true },
  }
  return link
}

describe('reconnecting', () => {
  it('asks again on a new connection when the resolver closes the one in use', async () => {
    const first = fakeLink(['lost'])
    const second = fakeLink([])
    const open = vi.fn().mockResolvedValue(second)
    const connection = reconnecting(first, open)

    await expect(connection.exchange(QUESTION)).resolves.toBe(REPLY)
    expect(open).toHaveBeenCalledTimes(1)
    expect(second.exchange).toHaveBeenCalledWith(QUESTION)
  })

  it('opens a new connection for the next question once the old one has gone', async () => {
    const first = fakeLink([])
    const second = fakeLink([])
    const connection = reconnecting(first, vi.fn().mockResolvedValue(second))

    await connection.exchange(QUESTION)
    first.close()
    await expect(connection.exchange(QUESTION)).resolves.toBe(REPLY)
    expect(second.exchange).toHaveBeenCalledTimes(1)
  })

  it('counts a question as failed when no answer comes, without reconnecting', async () => {
    const open = vi.fn()
    const connection = reconnecting(fakeLink(['timeout']), open)

    await expect(connection.exchange(QUESTION)).rejects.toThrow('No answer within 5000ms')
    expect(open).not.toHaveBeenCalled()
  })

  it('retries only once: losing the new connection too is a failed question', async () => {
    const connection = reconnecting(fakeLink(['lost']), vi.fn().mockResolvedValue(fakeLink(['lost'])))

    await expect(connection.exchange(QUESTION)).rejects.toBeInstanceOf(ConnectionLost)
  })

  it('fails the rest at once when the resolver cannot be reached again', async () => {
    const open = vi.fn().mockRejectedValue(new Error('No connection to dns.example within 5000ms'))
    const connection = reconnecting(fakeLink(['lost']), open)

    await expect(connection.exchange(QUESTION)).rejects.toThrow('No connection to dns.example')
    await expect(connection.exchange(QUESTION)).rejects.toThrow('No connection to dns.example')
    expect(open).toHaveBeenCalledTimes(1)
  })

  it('closes whichever connection is current', async () => {
    const first = fakeLink(['lost'])
    const second = fakeLink([])
    const connection = reconnecting(first, vi.fn().mockResolvedValue(second))

    await connection.exchange(QUESTION)
    connection.close()
    expect(second.closed).toBe(true)
  })
})

describe('a resolver that does not behave', () => {
  const closing: (() => void)[] = []
  afterEach(() => {
    vi.restoreAllMocks()
    closing.splice(0).forEach(close => close())
  })

  const listen = async (server: net.Server) => {
    closing.push(() => server.close())
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
    return (server.address() as net.AddressInfo).port
  }

  /** TLS connections made as plain ones, so that a test needs no certificate; `alpn` is what they agreed on. */
  const withoutTls = (alpn: string | false) =>
    vi.spyOn(tls, 'connect').mockImplementation(((options: { host: string; port: number }) => {
      const socket = net.connect({ host: options.host, port: options.port })
      socket.on('connect', () => socket.emit('secureConnect'))
      return Object.assign(socket, { alpnProtocol: alpn, authorized: true })
    }) as unknown as typeof tls.connect)

  it('is given the time limit for its whole answer over HTTP/2, not for each byte of it', async () => {
    const server = http2.createServer()
    server.on('stream', (stream: http2.ServerHttp2Stream) => {
      stream.on('error', () => {})
      stream.respond({ ':status': 200, 'content-type': 'application/dns-message' })
      const dripping = setInterval(() => stream.write('x'), 40)
      stream.on('close', () => clearInterval(dripping))
    })
    const port = await listen(server)
    withoutTls('h2')

    const session = await openResolverSession({ protocol: 'doh', server: `https://127.0.0.1:${port}/dns-query` }, 'example.com', 'A', 300)
    const began = performance.now()
    await expect(session.query()).resolves.toEqual({ answered: false, error: 'No answer within 300ms' })
    expect(performance.now() - began).toBeLessThan(1500)
    session.close()
  })

  it('is not listened to past what a reply can hold, over HTTP or TLS', async () => {
    const flood = Buffer.alloc(200_000)
    const web = http.createServer((_, res) => {
      res.on('error', () => {})
      res.writeHead(200)
      // Never ended: only its size can finish it.
      res.write(flood)
    })
    const doh = await openResolverSession({ protocol: 'doh', server: `http://127.0.0.1:${await listen(web)}/dns-query` }, 'example.com', 'A', 5000)
    await expect(doh.query()).resolves.toEqual({ answered: false, error: 'Resolver sent more than a DNS reply holds' })
    doh.close()

    // One that answers, and then goes on sending what nobody asked for.
    const hungUp = Promise.withResolvers<void>()
    const raw = net.createServer(socket => {
      socket.on('error', () => {})
      socket.on('close', () => hungUp.resolve())
      socket.once('data', () => socket.write(flood))
    })
    const port = await listen(raw)
    withoutTls(false)
    const dot = await openResolverSession({ protocol: 'dot', server: `127.0.0.1:${port}` }, 'example.com', 'A', 5000)
    await dot.query()
    await hungUp.promise
    dot.close()
  })

  it('is not asked at a link-local address, by either way of writing one', async () => {
    const connecting = vi.spyOn(net, 'connect')
    const connectingTls = vi.spyOn(tls, 'connect')
    for (const server of ['http://169.254.169.254/dns-query', 'http://2852039166/dns-query', 'https://[fe80::1]/dns-query', 'http://[::ffff:169.254.169.254]/dns-query']) {
      await expect(openResolverSession({ protocol: 'doh', server }, 'example.com', 'A', 300), server).rejects.toThrow('link-local')
    }
    await expect(openResolverSession({ protocol: 'dot', server: '169.254.169.254' }, 'example.com', 'A', 300)).rejects.toThrow('link-local')
    expect(connecting).not.toHaveBeenCalled()
    expect(connectingTls).not.toHaveBeenCalled()
  })
})
