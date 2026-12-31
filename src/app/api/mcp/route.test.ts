import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { NextRequest } from 'next/server'

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'clearping-mcp-route-'))
process.env.CLEARPING_DB_PATH = path.join(dir, 'test.db')
process.env.CLEARPING_EXTERNAL_PROBER = '1'

const { initDatabase, closeDatabase } = await import('@/lib/db/open')
const { POST } = await import('./route')
const { createUser } = await import('@/lib/security/store')
const { getAuth } = await import('@/lib/security/auth')
const { listActivity, setFactorPolicy } = await import('@/lib/security/settings-store')

async function signIn(): Promise<string> {
  const answer = await (await getAuth()).api.signInUsername({ body: { username: 'jo', password: 'a long password' }, asResponse: true })
  return answer.headers.getSetCookie().map(line => line.split(';')[0]).join('; ')
}

const ping = (id: number) => ({ jsonrpc: '2.0', id, method: 'ping' })

function send(body: unknown, more: Record<string, string> = {}) {
  return POST(
    new NextRequest('http://localhost:3000/api/mcp', {
      method: 'POST',
      headers: { host: 'localhost:3000', 'content-type': 'application/json', accept: 'application/json, text/event-stream', ...more },
      body: JSON.stringify(body),
    })
  )
}

beforeAll(async () => {
  await initDatabase()
  await createUser('jo', 'a long password', 'admin')
})

afterAll(async () => {
  await closeDatabase()
  fs.rmSync(dir, { recursive: true, force: true })
})

describe('someone signed in to the dashboard', () => {
  it('gets nothing while they owe a second factor an admin requires', async () => {
    const cookie = await signIn()
    await setFactorPolicy({ require: 'totp', appliesTo: 'everyone' })
    try {
      const answer = await send(ping(1), { cookie })
      expect(answer.status).toBe(403)
      expect((await answer.json()).error.message).toContain('an admin requires it')
    } finally {
      await setFactorPolicy({ require: 'none', appliesTo: 'everyone' })
    }
    expect((await send(ping(1), { cookie })).status).toBe(200)
  })

  it('has what they changed recorded, without the secrets in it', async () => {
    const monitor = { address: 'https://api.example.com/health', settings: { headers: [{ name: 'Authorization', value: 'Bearer s3cret' }] } }
    await send({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'add_monitors', arguments: { monitors: [monitor] } } }, { cookie: await signIn() })
    const entry = (await listActivity()).find(each => each.action.startsWith('mcp.'))
    expect(entry?.detail).toContain('Authorization')
    expect(entry?.detail).not.toContain('s3cret')
  })
})

describe('several messages sent as a list', () => {
  it('are answered up to the limit', async () => {
    const answer = await send(Array.from({ length: 20 }, (_, i) => ping(i)))
    expect(answer.status).toBe(200)
    expect(await answer.json()).toHaveLength(20)
  })

  it('are refused past it, with none of them run', async () => {
    const answer = await send(Array.from({ length: 21 }, (_, i) => ping(i)))
    expect(answer.status).toBe(400)
    expect((await answer.json()).error.message).toContain('at most 20')
  })
})
