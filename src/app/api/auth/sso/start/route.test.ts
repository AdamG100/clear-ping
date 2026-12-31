import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { NextRequest } from 'next/server'

/** Going off to the provider, which stands here as set up and reachable. */

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'clearping-sso-start-'))
process.env.CLEARPING_DB_PATH = path.join(dir, 'test.db')

vi.mock('@/lib/security/auth', async original => ({ ...(await original<typeof import('@/lib/security/auth')>()), ssoReady: async () => true }))
vi.mock('@/lib/security/oidc', async original => ({ ...(await original<typeof import('@/lib/security/oidc')>()), ssoUsable: () => true }))

const { initDatabase, closeDatabase } = await import('@/lib/db/open')
const { getAuth } = await import('@/lib/security/auth')
const { setFactorPolicy } = await import('@/lib/security/settings-store')
const { createUser } = await import('@/lib/security/store')
const { GET } = await import('./route')

beforeAll(async () => {
  await initDatabase()
  await createUser('jo', 'a long password', 'admin')
})

afterAll(async () => {
  await closeDatabase()
  fs.rmSync(dir, { recursive: true, force: true })
})

async function linkAs(cookie?: string): Promise<string> {
  const answer = await GET(new NextRequest('http://localhost/api/auth/sso/start?link=1', { headers: cookie ? { cookie } : {} }))
  return decodeURIComponent(answer.headers.get('location')!)
}

describe('linking an account to the provider', () => {
  it('waits until the account has the second factor an admin requires', async () => {
    const signedIn = await (await getAuth()).api.signInUsername({ body: { username: 'jo', password: 'a long password' }, asResponse: true })
    const cookie = signedIn.headers.getSetCookie().map(line => line.split(';')[0]).join('; ')

    expect(await linkAs()).toContain('Sign in first')
    await setFactorPolicy({ require: 'totp', appliesTo: 'everyone' })
    expect(await linkAs(cookie)).toContain('an admin requires it')
    await setFactorPolicy({ require: 'none', appliesTo: 'everyone' })
    expect(await linkAs(cookie)).not.toContain('an admin requires it')
  })
})
