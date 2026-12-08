import net from 'net'
import { afterEach, describe, expect, it } from 'vitest'
import { executeSslProbe } from './ssl'

const servers: net.Server[] = []
const sockets = new Set<net.Socket>()

/** A server on this machine that does what `behave` says with each connection. */
async function listen(behave: (socket: net.Socket) => void): Promise<number> {
  const server = net.createServer(socket => {
    sockets.add(socket)
    socket.on('close', () => sockets.delete(socket))
    socket.on('error', () => {})
    behave(socket)
  })
  servers.push(server)
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
  return (server.address() as net.AddressInfo).port
}

afterEach(async () => {
  for (const socket of sockets) socket.destroy()
  await Promise.all(servers.splice(0).map(server => new Promise(resolve => server.close(resolve))))
})

const here = { connectTo: { address: '127.0.0.1', family: 4 as const } }

describe('executeSslProbe', () => {
  it('turns away a host or port that cannot be right, without connecting', async () => {
    expect(await executeSslProbe('t', 'not a host', { port: 443 })).toMatchObject({ success: false, errorMessage: 'Invalid host: not a host' })
    expect(await executeSslProbe('t', 'example.net', { port: 0 })).toMatchObject({ success: false, errorMessage: 'Invalid port: 0' })
  })

  it('does not look at link-local addresses, where a cloud keeps its credentials', async () => {
    expect(await executeSslProbe('t', '169.254.169.254', { port: 443 })).toMatchObject({ success: false, errorMessage: expect.stringContaining('link-local') })
  })

  it('fails and says so when nothing is listening', async () => {
    const port = await listen(socket => socket.destroy())
    await Promise.all(servers.splice(0).map(server => new Promise(resolve => server.close(resolve))))
    const result = await executeSslProbe('t', 'example.net', { port }, here)
    expect(result.success).toBe(false)
    expect(result.errorMessage).toMatch(/refused|reset/i)
  })

  it('fails with the reason when what answers is not speaking TLS', async () => {
    const port = await listen(socket => socket.end('HTTP/1.1 400 Bad Request\r\n\r\n'))
    const result = await executeSslProbe('t', 'example.net', { port }, here)
    expect(result.success).toBe(false)
    expect(result.errorMessage).toBeTruthy()
    expect(result.details?.certExpiresAt).toBeUndefined()
  })

  it('gives up on a server that never answers, instead of hanging', async () => {
    const port = await listen(() => {})
    const result = await executeSslProbe('t', 'example.net', { port, timeout: 300 }, here)
    expect(result).toMatchObject({ success: false, errorMessage: 'No TLS handshake within 0.3s' })
  })

  it('says a mail server that will not start TLS does not offer it', async () => {
    const port = await listen(socket => {
      socket.write('220 mail.example.net ESMTP\r\n')
      socket.on('data', data => {
        const line = data.toString()
        if (line.startsWith('EHLO')) socket.write('250 mail.example.net\r\n')
        else socket.write('502 not implemented\r\n')
      })
    })
    const result = await executeSslProbe('t', 'example.net', { port, starttls: 'smtp' }, here)
    expect(result).toMatchObject({ success: false, errorMessage: 'The mail server does not offer STARTTLS: "502 not implemented"' })
  })
})
