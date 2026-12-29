import { randomBytes } from 'node:crypto'
import type sqlite3 from 'sqlite3'
import type { Database } from '../connection'
import { allSql } from './open'

/**
 * Moving the accounts and keys made before Better Auth into its tables, for a
 * database last used by a version from before it. One that has been past that
 * has them there already, copied with everything else.
 *
 * - An account keeps its id (the activity record names accounts by it), its
 *   role, its password (ClearPing's scrypt hash, which sign-in still reads),
 *   and its link to the identity provider.
 * - A key keeps working: both kept a SHA-256 of it, ClearPing's in hex and
 *   Better Auth's in base64url, so the hash is written again in the other
 *   encoding. A revoked key stays revoked, and listed. A key from before
 *   roles, with no maker on record, is given to the account named as having
 *   made it, or else to the first admin.
 * - Sessions are not moved: everyone signs in once more.
 *
 * The old tables stay in the SQLite database, and are not in PostgreSQL.
 */

const DONE = 'auth.legacyMoved'

interface LegacyUser {
  id: string
  username: string
  password_hash: string
  created_at: number
  last_login_at: number | null
  sso_subject: string | null
  role: string | null
}

interface LegacyKey {
  id: string
  name: string
  prefix: string
  key_hash: string
  access: string
  created_at: number
  created_by: string | null
  owner_id: string | null
  last_used_at: number | null
  revoked_at: number | null
}

const iso = (millis: number | null | undefined) => (millis ? new Date(millis).toISOString() : null)
const newId = () => randomBytes(24).toString('base64url')

async function rowsOf<T>(sqlite: sqlite3.Database, table: string): Promise<T[]> {
  const [found] = await allSql(sqlite, "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?", [table])
  return found ? allSql<T>(sqlite, `SELECT * FROM ${table} ORDER BY created_at`) : []
}

export async function moveLegacyAccounts(sqlite: sqlite3.Database, database: Database): Promise<{ users: number; keys: number } | null> {
  if (await database.get('SELECT 1 FROM settings WHERE key = ?', [DONE])) return null

  let users = 0
  let keys = 0
  const addAccount = (accountId: string, provider: string, user: string, password: string | null, at: string) =>
    database.run(
      'INSERT INTO account (id, "accountId", "providerId", "userId", password, "createdAt", "updatedAt") VALUES (?, ?, ?, ?, ?, ?, ?)',
      [newId(), accountId, provider, user, password, at, at]
    )

  for (const user of await rowsOf<LegacyUser>(sqlite, 'users')) {
    if (await database.get('SELECT 1 FROM "user" WHERE id = ?', [user.id])) continue
    const created = iso(user.created_at) ?? new Date().toISOString()
    let email = `${user.username.toLowerCase()}@users.clearping.invalid`
    if (await database.get('SELECT 1 FROM "user" WHERE email = ?', [email])) email = `${user.id}@users.clearping.invalid`
    await database.run(
      `INSERT INTO "user" (id, name, email, "emailVerified", image, "createdAt", "updatedAt", username, "displayUsername", role, banned, "lastLoginAt")
       VALUES (?, ?, ?, false, NULL, ?, ?, ?, ?, ?, false, ?)`,
      [user.id, user.username, email, created, created, user.username.toLowerCase(), user.username, user.role ?? 'admin', iso(user.last_login_at)]
    )
    if (user.password_hash) await addAccount(user.id, 'credential', user.id, user.password_hash, created)
    if (user.sso_subject) await addAccount(user.sso_subject, 'sso', user.id, null, created)
    users++
  }

  const legacyKeys = await rowsOf<LegacyKey>(sqlite, 'api_keys')
  const firstAdmin = legacyKeys.length > 0
    ? await database.get<{ id: string }>(`SELECT id FROM "user" WHERE role = 'admin' ORDER BY "createdAt" LIMIT 1`)
    : undefined
  for (const key of legacyKeys) {
    if (await database.get('SELECT 1 FROM apikey WHERE id = ?', [key.id])) continue
    const owned = key.owner_id ? await database.get<{ id: string }>('SELECT id FROM "user" WHERE id = ?', [key.owner_id]) : undefined
    const named = key.created_by
      ? await database.get<{ id: string }>('SELECT id FROM "user" WHERE username = ?', [key.created_by.toLowerCase()])
      : undefined
    const owner = (owned ?? named ?? firstAdmin)?.id
    if (!owner) continue
    const created = iso(key.created_at) ?? new Date().toISOString()
    await database.run(
      `INSERT INTO apikey (id, "configId", name, start, "referenceId", prefix, key, enabled, "rateLimitEnabled", "rateLimitTimeWindow", "rateLimitMax",
         "requestCount", remaining, "lastRequest", "expiresAt", "createdAt", "updatedAt", permissions, metadata)
       VALUES (?, 'default', ?, ?, ?, 'cp_', ?, ?::int = 1, false, 86400000, 10, 0, NULL, ?, NULL, ?, ?, ?, ?)`,
      [
        key.id,
        key.name,
        key.prefix,
        owner,
        Buffer.from(key.key_hash, 'hex').toString('base64url'),
        !key.revoked_at,
        iso(key.last_used_at),
        created,
        iso(key.revoked_at) ?? created,
        JSON.stringify({ clearping: key.access === 'write' ? ['read', 'write'] : ['read'] }),
        JSON.stringify({ createdBy: key.created_by, ...(key.revoked_at ? { revokedAt: key.revoked_at } : {}) }),
      ]
    )
    keys++
  }

  await database.run("INSERT INTO settings (key, value) VALUES (?, 'true') ON CONFLICT (key) DO NOTHING", [DONE])
  if (users || keys) console.log(`Sign-in: moved ${users} account(s) and ${keys} key(s) to Better Auth`)
  return { users, keys }
}
