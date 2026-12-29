import { afterAll, describe, expect, it } from 'vitest'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'clearping-auth-move-'))
const dbFile = path.join(dir, 'test.db')
process.env.CLEARPING_DB_PATH = dbFile

const { closeDatabase, getDatabase } = await import('../open')
const { openUpgradedSqlite, closeSqlite, runSql } = await import('./open')
const { hashPassword } = await import('@/lib/security/secrets')

const OLD_KEY = 'cp_' + 'k'.repeat(43)
const REVOKED_KEY = 'cp_' + 'r'.repeat(43)
const hex = (key: string) => createHash('sha256').update(key).digest('hex')

afterAll(async () => {
  await closeDatabase()
  fs.rmSync(dir, { recursive: true, force: true })
})

/** An install from before Better Auth: accounts and keys in ClearPing's own tables. */
async function legacyInstall() {
  const old = await openUpgradedSqlite(dbFile)
  const run = (sql: string, params: unknown[]) => runSql(old, sql, params)
  const now = Date.now() - 86_400_000
  await run('INSERT INTO users (id, username, password_hash, created_at, last_login_at, sso_issuer, sso_subject, role) VALUES (?, ?, ?, ?, ?, ?, ?, ?)', [
    'user-adam', 'Adam', await hashPassword('an old long password'), now, now, 'https://auth.example/', 'sub-adam', 'admin',
  ])
  await run('INSERT INTO users (id, username, password_hash, created_at, role) VALUES (?, ?, ?, ?, ?)', ['user-sam', 'sam', '', now, 'viewer'])
  await run('INSERT INTO api_keys (id, name, prefix, key_hash, access, created_at, created_by, owner_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?)', [
    'key-old', 'Claude', OLD_KEY.slice(0, 9), hex(OLD_KEY), 'write', now, 'Adam', null,
  ])
  await run('INSERT INTO api_keys (id, name, prefix, key_hash, access, created_at, created_by, owner_id, revoked_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)', [
    'key-revoked', 'Old script', REVOKED_KEY.slice(0, 9), hex(REVOKED_KEY), 'read', now, 'sam', 'user-sam', now,
  ])
  await closeSqlite(old)
}

describe('moving to Better Auth', () => {
  it('brings accounts across with their passwords, roles and links, and keys still working', async () => {
    await legacyInstall()
    const store = await import('@/lib/security/store')
    const { getAuth } = await import('@/lib/security/auth')
    const { identify } = await import('@/lib/security/access')

    const users = await store.listUsers()
    expect(users.map(user => [user.id, user.username, user.role, user.sso, user.hasPassword])).toEqual([
      ['user-adam', 'Adam', 'admin', true, true],
      ['user-sam', 'sam', 'viewer', false, false],
    ])

    // The password set before the move still signs in.
    const auth = await getAuth()
    expect((await auth.api.signInUsername({ body: { username: 'adam', password: 'an old long password' }, asResponse: true })).ok).toBe(true)

    // The key made before the move still works, as the account named its maker, and the revoked one does not.
    const asKey = (key: string) => identify(new Request('https://ping.example/api/targets', { headers: { authorization: `Bearer ${key}` } }))
    expect((await asKey(OLD_KEY)).actor).toMatchObject({ kind: 'key', id: 'key-old', name: 'Claude', access: 'write' })
    expect(await asKey(REVOKED_KEY)).toEqual({ actor: null, invalidKey: true })
    expect((await store.listApiKeys()).map(key => [key.id, key.ownerId, key.revokedAt === null])).toEqual([
      ['key-old', 'user-adam', true],
      ['key-revoked', 'user-sam', false],
    ])
  }, 30_000)

  it('happens once', async () => {
    const { moveLegacyAccounts } = await import('./legacy-accounts')
    const old = await openUpgradedSqlite(dbFile)
    expect(await moveLegacyAccounts(old, await getDatabase())).toBeNull()
    await closeSqlite(old)
  })
})
