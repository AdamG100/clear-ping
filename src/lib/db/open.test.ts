import net from 'node:net'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { closeDatabase, initDatabase } from './open'
import { upgradeProgress } from './upgrade-progress'

const given = { ...process.env }

afterEach(async () => {
  await closeDatabase()
  for (const name of Object.keys(process.env)) if (name.startsWith('CLEARPING_')) delete process.env[name]
  Object.assign(process.env, given)
  vi.restoreAllMocks()
})

/** A port nothing listens on. */
const freePort = () => new Promise<number>(resolve => {
  const server = net.createServer().listen(0, '127.0.0.1', () => {
    const { port } = server.address() as net.AddressInfo
    server.close(() => resolve(port))
  })
})

describe('a server of your own', () => {
  it('has its database made when it has none by that name', async () => {
    const db = await initDatabase()
    expect(await db.get('SELECT current_database() AS name')).toEqual({ name: process.env.CLEARPING_POSTGRES_DATABASE })
    expect(upgradeProgress().phase).toBe('ready')
  })

  it('that refuses the password says which settings to look at, and never the password', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {})
    process.env.CLEARPING_POSTGRES_PASSWORD = 'wrong-secret-word'
    await expect(initDatabase()).rejects.toThrow('Check CLEARPING_POSTGRES_USER and CLEARPING_POSTGRES_PASSWORD')
    const progress = upgradeProgress()
    expect(progress.phase).toBe('failed')
    // What the page shows anyone names no server and no account.
    expect(progress.reason).not.toContain(process.env.CLEARPING_POSTGRES_HOST)
    expect(JSON.stringify([progress, logged.mock.calls.map(call => String((call[1] as Error)?.stack))])).not.toContain('wrong-secret-word')
  })

  it('that is only just starting is waited for, and the page says so', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {})
    const host = given.CLEARPING_POSTGRES_HOST!
    const real = Number(given.CLEARPING_POSTGRES_PORT)
    const port = await freePort()
    Object.assign(process.env, { CLEARPING_POSTGRES_HOST: '127.0.0.1', CLEARPING_POSTGRES_PORT: String(port) })
    const opening = initDatabase()
    await vi.waitFor(() => expect(upgradeProgress().steps).toMatchObject([{ id: 'waiting-for-server', status: 'running' }]), 5000)

    const sockets = new Set<net.Socket>()
    const door = net.createServer(socket => {
      const through = host.startsWith('/') ? net.connect(`${host}/.s.PGSQL.${real}`) : net.connect(real, host)
      for (const end of [socket, through]) { sockets.add(end); end.on('error', () => {}) }
      socket.pipe(through).pipe(socket)
    }).listen(port, '127.0.0.1')
    try {
      await opening
      expect(upgradeProgress().phase).toBe('ready')
      expect(upgradeProgress().steps.some(step => step.id === 'waiting-for-server')).toBe(false)
      await closeDatabase()
    } finally {
      sockets.forEach(socket => socket.destroy())
      door.close()
    }
  })
})
