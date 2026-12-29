import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { randomUUID } from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { MEASUREMENT_INDEXES } from '../schema'
import { closeDatabase, getDatabase, initDatabase } from '../open'
import { upgradeProgress } from '../upgrade-progress'
import { converted, IMPORTED_KEY } from './import'
import { allSql, closeSqlite, openUpgradedSqlite, runSql } from './open'

/**
 * The move to PostgreSQL when what it finds is not in order, or something goes
 * wrong half-way: nothing may be lost, and nothing may be half done.
 */

type Sqlite = Awaited<ReturnType<typeof openUpgradedSqlite>>

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'clearping-import-'))
let file = ''

/** An SQLite database of the last shape there was, with this done to it. */
async function old(change: (sqlite: Sqlite) => Promise<void>) {
  const sqlite = await openUpgradedSqlite(file)
  try {
    await runSql(sqlite, 'PRAGMA foreign_keys = OFF')
    await runSql(sqlite, "INSERT INTO targets (id, name, host, probe_type, interval, status, created_at, updated_at) VALUES ('t', 'Router', '192.0.2.1', 'ping', 60, 'active', 1, 1)")
    await change(sqlite)
  } finally {
    await closeSqlite(sqlite)
  }
}

const reading = (sqlite: Sqlite, id: string, timestamp: unknown, more: { target?: string; latency?: unknown; success?: unknown; error?: string } = {}) =>
  runSql(sqlite, 'INSERT INTO measurements (id, target_id, timestamp, latency, success, error_message) VALUES (?, ?, ?, ?, ?, ?)', [
    id, more.target ?? 't', timestamp, more.latency ?? 5, more.success ?? 1, more.error ?? null,
  ])

const all = async <T>(sql: string) => (await getDatabase()).all<T>(sql)
const count = async (table: string) => (await all<{ n: number }>(`SELECT COUNT(*) AS n FROM ${table}`))[0].n

beforeEach(async () => {
  await closeDatabase()
  file = path.join(root, `${randomUUID()}.db`)
  process.env.CLEARPING_DB_PATH = file
  process.env.CLEARPING_POSTGRES_DATABASE = `test_${randomUUID().replaceAll('-', '')}`
})

afterAll(async () => {
  await closeDatabase()
  fs.rmSync(root, { recursive: true, force: true })
})

describe('every table and column of the SQLite database', () => {
  // What is not in PostgreSQL, on purpose: accounts and keys from before
  // Better Auth (moved into its tables), and what older versions left in
  // their tables for the version before them. And the id of a reading, which
  // nothing used.
  const NOT_MOVED = [
    'measurements.id', 'alert_rules', 'api_keys', 'sessions', 'users',
    'alerts.destination', 'alerts.webhook_url', 'alerts.mention_role_ids', 'alerts.mention_user_ids',
  ]

  it('has a place in PostgreSQL, or is known not to need one', async () => {
    await old(async () => {})
    await initDatabase()
    const there = new Set((await all<{ name: string }>(
      `SELECT table_name || '.' || column_name AS name FROM information_schema.columns WHERE table_schema = 'public'
       UNION SELECT table_name::text FROM information_schema.tables WHERE table_schema = 'public'`
    )).map(row => row.name))

    const sqlite = await openUpgradedSqlite(file)
    const missing: string[] = []
    for (const { name } of await allSql<{ name: string }>(sqlite, "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'")) {
      if (!there.has(name)) missing.push(name)
      else for (const column of await allSql<{ name: string }>(sqlite, `PRAGMA table_info("${name}")`)) {
        if (!there.has(`${name}.${column.name}`)) missing.push(`${name}.${column.name}`)
      }
    }
    await closeSqlite(sqlite)
    expect(missing.filter(name => !NOT_MOVED.includes(name))).toEqual([])
  })
})

describe('rows that are not in order', () => {
  it('leaves out what belongs to something deleted, and lets go of what only pointed at it', async () => {
    await old(async sqlite => {
      await reading(sqlite, 'kept', 1000)
      await reading(sqlite, 'ghost', 1000, { target: 'deleted' })
      await runSql(sqlite, "INSERT INTO alert_targets (alert_id, target_id) VALUES ('missing', 't')")
    })
    await initDatabase()
    expect(await all('SELECT target_id, timestamp FROM measurements')).toEqual([{ target_id: 't', timestamp: 1000 }])
    expect(await count('alert_targets')).toBe(0)
  })

  it('takes text with a NUL in it, a fraction for a time, and a number kept as text', async () => {
    await old(async sqlite => {
      await reading(sqlite, 'nul', 1000.4, { error: 'bad\u0000answer', latency: '12.5' })
    })
    await initDatabase()
    expect(await all('SELECT timestamp, latency, error_message FROM measurements')).toEqual([
      { timestamp: 1000, latency: 12.5, error_message: 'badanswer' },
    ])
  })

  it('leaves out a damaged reading, and only that one', async () => {
    const warned = vi.spyOn(console, 'warn').mockImplementation(() => {})
    await old(async sqlite => {
      for (let i = 0; i < 20; i++) await reading(sqlite, `r${i}`, i === 7 ? 'not a time' : i)
    })
    await initDatabase()
    expect(await count('measurements')).toBe(19)
    expect(warned).toHaveBeenCalledWith(expect.stringContaining('1 damaged row of measurements'))
    warned.mockRestore()
  })
})

describe('a move that fails', () => {
  it('leaves PostgreSQL empty and the SQLite database as it was, and is done again at the next start', async () => {
    const silent = vi.spyOn(console, 'error').mockImplementation(() => {})
    await old(async sqlite => {
      // Readings without a time, too many to be a fault in one row.
      for (let i = 0; i < 40; i++) await reading(sqlite, `r${i}`, i < 30 ? 'not a time' : i)
    })
    await expect(initDatabase()).rejects.toThrow(/did not take 30 rows of 40 from measurements, so nothing was moved/)
    silent.mockRestore()
    expect(upgradeProgress()).toMatchObject({ phase: 'failed', moving: true })
    expect(upgradeProgress().steps.find(step => step.status === 'failed')?.label).toBe('Moving readings')

    // Put right, the next start moves all of it: the monitors copied before the fault are not there twice.
    const sqlite = await openUpgradedSqlite(file)
    expect((await allSql<{ n: number }>(sqlite, 'SELECT COUNT(*) AS n FROM measurements'))[0].n).toBe(40)
    await runSql(sqlite, "UPDATE measurements SET timestamp = 500 WHERE typeof(timestamp) = 'text'")
    await closeSqlite(sqlite)
    await initDatabase()
    expect(await count('measurements')).toBe(40)
    expect(await count('targets')).toBe(1)
    const indexes = (await all<{ name: string }>("SELECT indexname AS name FROM pg_indexes WHERE tablename = 'measurements'")).map(row => row.name)
    expect(indexes).toEqual(expect.arrayContaining(Object.keys(MEASUREMENT_INDEXES)))
  })
})

describe('when it is done', () => {
  it('is not done again, even once every monitor has been deleted', async () => {
    await old(async sqlite => reading(sqlite, 'r', 1))
    const database = await initDatabase()
    await database.run('DELETE FROM targets')
    await closeDatabase()
    await initDatabase()
    expect(await count('targets')).toBe(0)
    expect(await count('measurements')).toBe(0)
  })

  it('counts numbered rows on from the last one there was', async () => {
    await old(async sqlite => {
      await runSql(sqlite, "INSERT INTO activity (id, at, actor_kind, actor_name, via, action) VALUES (41, 1, 'user', 'sam', 'web', 'login')")
    })
    const database = await initDatabase()
    const next = await database.get<{ id: number }>("INSERT INTO activity (at, actor_kind, actor_name, via, action) VALUES (2, 'user', 'sam', 'web', 'login') RETURNING id")
    expect(next?.id).toBe(42)
  })

  it('never writes over a PostgreSQL database that is in use', async () => {
    const warned = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const database = await initDatabase()
    await database.run("INSERT INTO targets (id, name, host, probe_type, interval, status, created_at, updated_at) VALUES ('new', 'New', '192.0.2.9', 'ping', 60, 'active', 1, 1)")
    await closeDatabase()
    await old(async () => {})
    await initDatabase()
    expect(await all('SELECT id FROM targets')).toEqual([{ id: 'new' }])
    expect(await all(`SELECT 1 FROM settings WHERE key = '${IMPORTED_KEY}'`)).toEqual([])
    expect(warned).toHaveBeenCalledWith(expect.stringContaining('was not brought over'))
    warned.mockRestore()
  })
})

describe('a value as PostgreSQL takes it', () => {
  it.each([
    [1, 'boolean', true],
    [0, 'boolean', false],
    [1700000000000, 'timestamp with time zone', '2023-11-14T22:13:20.000Z'],
    ['1700000000000.0', 'timestamp with time zone', '2023-11-14T22:13:20.000Z'],
    ['2023-11-14T22:13:20.000Z', 'timestamp with time zone', '2023-11-14T22:13:20.000Z'],
    ['never', 'timestamp with time zone', null],
    [1.6, 'bigint', 2],
    ['x', 'double precision', null],
    [12, 'text', '12'],
    [null, 'text', null],
  ])('%j as %s is %j', (value, type, expected) => {
    expect(converted(value, { type, required: false })).toEqual(expected)
  })
})
