import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { NextRequest } from 'next/server'

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'clearping-security-'))
process.env.CLEARPING_DB_PATH = path.join(dir, 'test.db')

const { initDatabase, closeDatabase, getDatabase } = await import('../db/open')
const store = await import('./store')
const { changeRole, getAuth } = await import('./auth')
const { identify, securityPolicy } = await import('./access')
const ssoLink = await import('@/app/api/security/sso/link/route')

const PASSWORD = 'a long password'

function request(headers: Record<string, string> = {}) {
  return new Request('https://ping.example/api/targets', { headers })
}

/** Sign in as Better Auth does for the login route; the cookie it sets, as a browser would send it back. */
async function signIn(username: string, password = PASSWORD): Promise<string | null> {
  const auth = await getAuth()
  const answer = await auth.api.signInUsername({ body: { username, password }, asResponse: true }).catch(() => null)
  if (!answer?.ok) return null
  return answer.headers.getSetCookie().map(line => line.split(';')[0]).join('; ')
}

const as = (cookie: string | null) => identify(request(cookie ? { cookie } : {}))

beforeAll(async () => {
  await initDatabase()
})

afterAll(async () => {
  await closeDatabase()
  fs.rmSync(dir, { recursive: true, force: true })
})

afterEach(() => vi.unstubAllEnvs())

describe('accounts and sessions', () => {
  it('makes an account, signs it in, and knows it by its cookie', async () => {
    const user = await store.createUser('Adam', PASSWORD, 'admin')
    expect(user).toMatchObject({ username: 'Adam', role: 'admin', hasPassword: true, sso: false })
    expect(await store.countUsers()).toBe(1)

    expect(await signIn('adam', 'wrong password!')).toBeNull()
    expect(await signIn('nobody')).toBeNull()
    const cookie = await signIn('ADAM')
    expect(cookie).toContain(store.SESSION_COOKIE)
    expect((await as(cookie)).actor).toEqual({ kind: 'user', id: user.id, name: 'Adam', role: 'admin' })

    const auth = await getAuth()
    await auth.api.signOut({ headers: new Headers({ cookie: cookie! }) })
    expect((await as(cookie)).actor).toBeNull()
  })

  it('will not make two accounts of one name, whatever the case', async () => {
    await expect(store.createUser('adam', 'another long one', 'viewer')).rejects.toThrow('taken')
    await expect(store.createUser('bad name!', 'another long one', 'viewer')).rejects.toThrow('A username')
  })

  it('refuses a cookie that was tampered with', async () => {
    const cookie = await signIn('adam')
    expect((await as(cookie!.replace(/=([^.]+)\./, '=x$1.'))).actor).toBeNull()
  })

  it('checks a password without signing in', async () => {
    const [adam] = await store.listUsers()
    expect(await store.checkPassword(adam.id, PASSWORD)).toBe(true)
    expect(await store.checkPassword(adam.id, 'not it at all')).toBe(false)
  })
})

describe('sessions made through the identity provider', () => {
  /** A session as a sign-in through the provider leaves one: marked, with the provider's session id. */
  async function viaSso(username: string, sub: string, sid: string | null) {
    const cookie = await signIn(username)
    const db = await getDatabase()
    const user = (await store.listUsers()).find(each => each.username.toLowerCase() === username.toLowerCase())!
    if (!(await db.get(`SELECT 1 FROM account WHERE "userId" = ? AND "providerId" = 'sso'`, [user.id]))) {
      await db.run(
        `INSERT INTO account (id, "accountId", "providerId", "userId", "idToken", "createdAt", "updatedAt") VALUES (?, ?, 'sso', ?, 'the.id.token', now(), now())`,
        [`acct-${sub}`, sub, user.id]
      )
    }
    const token = decodeURIComponent(cookie!.split('=')[1].split('.')[0])
    await db.run('UPDATE session SET "viaSso" = true, "ssoSid" = ? WHERE token = ?', [sid, token])
    return cookie
  }

  it('says which sign-in at the provider a session came from', async () => {
    await store.createUser('jo', PASSWORD, 'editor')
    const sso = await viaSso('jo', 'sub-jo', 'sid-laptop')
    const password = await signIn('jo')
    expect(await store.sessionSso(new Headers({ cookie: sso! }))).toEqual({ sid: 'sid-laptop', idToken: 'the.id.token' })
    expect(await store.sessionSso(new Headers({ cookie: password! }))).toBeNull()
    expect((await store.listUsers()).find(user => user.username === 'jo')).toMatchObject({ sso: true, hasPassword: true })
  })

  it('ends the session a sign-out at the provider names, and leaves the rest', async () => {
    const laptop = await viaSso('jo', 'sub-jo', 'sid-laptop-2')
    const phone = await viaSso('jo', 'sub-jo', 'sid-phone')
    const password = await signIn('jo')

    const ended = await store.endSsoSessions({ sub: 'sub-jo', sid: 'sid-laptop-2' })
    expect(ended.map(user => user.username)).toEqual(['jo'])
    expect((await as(laptop)).actor).toBeNull()
    expect((await as(phone)).actor).not.toBeNull()

    // Without a session id, everything they signed in to through the provider; never a password session.
    await store.endSsoSessions({ sub: 'sub-jo' })
    expect((await as(phone)).actor).toBeNull()
    expect((await as(password)).actor).not.toBeNull()
  })

  it('takes a session whose sign-in gave no id to be the one ended, when it is the same person', async () => {
    await store.createUser('sam', PASSWORD, 'viewer')
    const unnamed = await viaSso('sam', 'sub-sam', null)
    const someoneElse = await viaSso('adam', 'sub-adam', null)
    await store.endSsoSessions({ sub: 'sub-sam', sid: 'sid-anything' })
    expect((await as(unnamed)).actor).toBeNull()
    expect((await as(someoneElse)).actor).not.toBeNull()
    expect(await store.endSsoSessions({ sub: 'nobody-at-all' })).toEqual([])
  })

  it('unlinks an account from the provider', async () => {
    const sam = (await store.listUsers()).find(user => user.username === 'sam')!
    const throughProvider = await viaSso('sam', 'sub-sam', null)
    const password = await signIn('sam')
    const someoneElse = await viaSso('adam', 'sub-adam', null)
    await store.unlinkSso(sam.id)
    expect(await store.getUser(sam.id)).toMatchObject({ sso: false })
    // What the provider let in goes with it; a password session and other people's stay.
    expect((await as(throughProvider)).actor).toBeNull()
    expect((await as(password)).actor).not.toBeNull()
    expect((await as(someoneElse)).actor).not.toBeNull()
  })

  it('will not unlink an account where that leaves it no way in', async () => {
    const cookie = await viaSso('sam', 'sub-sam', null)
    const unlink = () => ssoLink.DELETE(new NextRequest('http://localhost/api/security/sso/link', { method: 'DELETE', headers: { cookie: cookie! } }))
    await store.setSecuritySettings({ passwordLogin: false })
    try {
      expect((await unlink()).status).toBe(400)
      expect((await as(cookie)).actor).not.toBeNull()
    } finally {
      await store.setSecuritySettings({ passwordLogin: true })
    }
    expect((await unlink()).status).toBe(200)
    expect((await as(cookie)).actor).toBeNull()
  })
})

describe('keys', () => {
  it('knows a key by itself, keeps only its hash, and stops knowing it once revoked', async () => {
    const [adam] = await store.listUsers()
    const { key, record } = await store.createApiKey('Claude', 'read', { id: adam.id, name: adam.username })
    expect(key).toMatch(/^cp_[A-Za-z0-9_-]{43}$/)
    expect(key.startsWith(record.prefix)).toBe(true)
    expect(record).toMatchObject({ name: 'Claude', access: 'read', createdBy: 'Adam', ownerId: adam.id, revokedAt: null })

    expect((await identify(request({ authorization: `Bearer ${key}` }))).actor).toEqual({ kind: 'key', id: record.id, name: 'Claude', access: 'read' })
    expect((await identify(request({ 'x-api-key': key }))).actor).toMatchObject({ name: 'Claude' })

    // Only its hash is kept.
    const db = await getDatabase()
    expect(JSON.stringify(await db.get('SELECT * FROM apikey WHERE id = ?', [record.id]))).not.toContain(key)

    await store.revokeApiKey(record.id)
    expect(await identify(request({ authorization: `Bearer ${key}` }))).toEqual({ actor: null, invalidKey: true })
    expect((await store.listApiKeys()).find(each => each.id === record.id)?.revokedAt).not.toBeNull()
  })

  it('keeps a key that expires listed, and stops honouring it once the time has passed', async () => {
    const [adam] = await store.listUsers()
    const { key, record } = await store.createApiKey('Week', 'read', { id: adam.id, name: adam.username }, 7)
    expect(record).toMatchObject({ expiresInDays: 7, revokedAt: null })
    expect(record.expiresAt).toBeGreaterThan(Date.now())
    expect((await identify(request({ authorization: `Bearer ${key}` }))).actor).toMatchObject({ name: 'Week', access: 'read' })

    const db = await getDatabase()
    const row = (await db.get<{ metadata: string }>('SELECT metadata FROM apikey WHERE id = ?', [record.id]))!
    const metadata = JSON.parse(row.metadata) as { expiresAt: number }
    metadata.expiresAt = Date.now() - 1000
    await db.run('UPDATE apikey SET metadata = ? WHERE id = ?', [JSON.stringify(metadata), record.id])

    expect(await identify(request({ authorization: `Bearer ${key}` }))).toEqual({ actor: null, invalidKey: true })
    const listed = (await store.listApiKeys()).find(each => each.id === record.id)
    expect(listed?.expiresAt).toBeLessThan(Date.now())
    expect(listed?.revokedAt).toBeNull()
  })

  it('re-rolls a key into a new one and revokes the old, keeping the name, level and lifetime', async () => {
    const [adam] = await store.listUsers()
    const { key, record } = await store.createApiKey('Home', 'write', { id: adam.id, name: adam.username }, 30)
    const rolled = await store.rerollApiKey(record.id)
    expect(rolled).not.toBeNull()
    expect(rolled!.key).not.toBe(key)
    expect(rolled!.key.startsWith(rolled!.record.prefix)).toBe(true)
    expect(rolled!.record).toMatchObject({ name: 'Home', access: 'write', expiresInDays: 30, revokedAt: null, ownerId: adam.id })
    expect(rolled!.record.id).not.toBe(record.id)
    expect(rolled!.replaced.revokedAt).not.toBeNull()

    expect(await identify(request({ authorization: `Bearer ${key}` }))).toEqual({ actor: null, invalidKey: true })
    expect((await identify(request({ authorization: `Bearer ${rolled!.key}` }))).actor).toMatchObject({ name: 'Home', access: 'write' })
    expect(await store.rerollApiKey(record.id)).toBeNull()
  })

  it('calls a made-up key invalid rather than treating it as nobody', async () => {
    expect(await identify(request({ authorization: 'Bearer cp_madeup' }))).toEqual({ actor: null, invalidKey: true })
  })

  it('still honours CLEARPING_MCP_TOKEN, as a key that may change things', async () => {
    const identity = await identify(request({ authorization: 'Bearer old-token' }), 'old-token')
    expect(identity.actor).toMatchObject({ kind: 'key', access: 'write', name: 'CLEARPING_MCP_TOKEN' })
  })
})

describe('roles', () => {
  it('never leaves no admin: the primary account stays one, and stays', async () => {
    const adam = (await store.listUsers()).find(user => user.username === 'Adam')!
    expect(adam).toMatchObject({ role: 'admin', primary: true })
    await expect(store.setRole(adam.id, 'viewer')).rejects.toThrow('primary account')
    await expect(store.deleteUser(adam.id)).rejects.toThrow('primary account')

    // Any other admin can be made something else, or removed: the primary one remains.
    const second = await store.createUser('second-admin', PASSWORD, 'admin')
    await expect(store.setRole(adam.id, 'editor')).rejects.toThrow('primary account')
    expect((await store.setRole(second.id, 'viewer')).role).toBe('viewer')
    await store.deleteUser(second.id)
  })

  it('leaves one admin when every admin is made something else at the same moment', async () => {
    const adam = (await store.listUsers()).find(user => user.username === 'Adam')!
    const others = [await store.createUser('admin-b', PASSWORD, 'admin'), await store.createUser('admin-c', PASSWORD, 'admin')]
    const db = await getDatabase()
    const changed = await Promise.all([adam, ...others].map(user => changeRole(db, user.id, 'viewer')))
    expect(changed.filter(Boolean)).toHaveLength(2)
    expect(await store.countAdmins()).toBe(1)

    await changeRole(db, adam.id, 'admin')
    for (const other of others) await store.deleteUser(other.id)
  })

  it('takes a role change at once, on the next request of a session already signed in', async () => {
    const pat = await store.createUser('pat', PASSWORD, 'editor')
    const cookie = await signIn('pat')
    await store.setRole(pat.id, 'viewer')
    expect((await as(cookie)).actor).toMatchObject({ role: 'viewer' })
  })

  it('never lets a key do more than the account that made it, now', async () => {
    const lee = await store.createUser('lee', PASSWORD, 'editor')
    const { key } = await store.createApiKey("Lee's GPT", 'write', { id: lee.id, name: lee.username })
    const asKey = async () => (await identify(request({ authorization: `Bearer ${key}` }))).actor
    expect(await asKey()).toMatchObject({ access: 'write' })

    await store.setRole(lee.id, 'viewer')
    expect(await asKey()).toMatchObject({ access: 'read' })

    // Gone with the account that made it, and its sessions with it.
    const cookie = await signIn('lee')
    await store.deleteUser(lee.id)
    expect(await identify(request({ authorization: `Bearer ${key}` }))).toEqual({ actor: null, invalidKey: true })
    expect((await as(cookie)).actor).toBeNull()
  })

  it('lists only the keys an account made, when asked for its own', async () => {
    const kim = await store.createUser('kim', PASSWORD, 'viewer')
    await store.createApiKey("Kim's script", 'read', { id: kim.id, name: kim.username })
    expect((await store.listApiKeys(kim.id)).map(key => key.name)).toEqual(["Kim's script"])
    expect((await store.listApiKeys()).length).toBeGreaterThan(1)
  })
})

describe('the switches', () => {
  it('are off until turned on', async () => {
    expect(await securityPolicy()).toMatchObject({ loginRequired: false, mcpKeyRequired: false, recovery: false })
  })

  it('asks for a key at the MCP address whenever sign-in is on', async () => {
    await store.setSecuritySettings({ loginRequired: true })
    expect(await securityPolicy()).toMatchObject({ loginRequired: true, mcpKeyRequired: true })
  })

  it('are overridden by CLEARPING_AUTH=off, for getting back in', async () => {
    vi.stubEnv('CLEARPING_AUTH', 'off')
    expect(await securityPolicy()).toMatchObject({ loginRequired: false, recovery: true })
    await store.setSecuritySettings({ loginRequired: false })
  })

  it('can ask for sign-in only to change things, which sign-in for everything includes', async () => {
    expect(await securityPolicy()).toMatchObject({ loginRequired: false, changesNeedSignIn: false })
    await store.setSecuritySettings({ changesNeedSignIn: true })
    expect(await securityPolicy()).toMatchObject({ loginRequired: false, changesNeedSignIn: true })
    vi.stubEnv('CLEARPING_AUTH', 'off')
    expect(await securityPolicy()).toMatchObject({ changesNeedSignIn: false })
    vi.unstubAllEnvs()
    await store.setSecuritySettings({ changesNeedSignIn: false, loginRequired: true })
    expect(await securityPolicy()).toMatchObject({ changesNeedSignIn: true })
    await store.setSecuritySettings({ loginRequired: false })
  })

  it('keep the websites that may call the API, and none until some are listed', async () => {
    expect((await securityPolicy()).corsOrigins).toEqual([])
    await store.setCorsOrigins(['https://home.example.com'])
    expect((await securityPolicy()).corsOrigins).toEqual(['https://home.example.com'])
    await store.setCorsOrigins([])
    expect((await securityPolicy()).corsOrigins).toEqual([])
  })

  it('remembers that an admin left the first-run prompt, apart from the switches', async () => {
    expect(await store.isSetupAdviceDismissed()).toBe(false)
    await store.dismissSetupAdvice()
    expect(await store.isSetupAdviceDismissed()).toBe(true)
    expect(await securityPolicy()).toMatchObject({ loginRequired: false })
    await store.dismissSetupAdvice()
    expect(await store.isSetupAdviceDismissed()).toBe(true)
  })

  it('stop password sign-in when it is turned off, and CLEARPING_AUTH=off brings it back', async () => {
    await store.setSecuritySettings({ passwordLogin: false })
    expect(await signIn('kim')).toBeNull()
    vi.stubEnv('CLEARPING_AUTH', 'off')
    expect(await signIn('kim')).not.toBeNull()
    await store.setSecuritySettings({ passwordLogin: true })
  })
})

describe('activity', () => {
  it('records who did what, newest first, and pages back', async () => {
    const actor = { kind: 'key', id: 'k', name: 'GPT', access: 'write' } as const
    await store.recordActivity(actor, 'mcp', 'mcp.add_targets', '{"targets":[]}')
    await store.recordActivity(store.ANONYMOUS, 'dashboard', 'target.delete', 'Router')

    const [newest, older] = await store.listActivity(2)
    expect(newest).toMatchObject({ action: 'target.delete', actor: { kind: 'anonymous', name: 'Anonymous' }, via: 'dashboard' })
    expect(older).toMatchObject({ action: 'mcp.add_targets', actor: { kind: 'key', name: 'GPT' }, via: 'mcp' })

    const page = await store.listActivity(10, newest.id)
    expect(page[0].id).toBe(older.id)
  })
})
