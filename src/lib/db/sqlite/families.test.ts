import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { allSql, closeSqlite, openUpgradedSqlite, runSql } from './open'

const dbFile = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'clearping-old-families-')), 'test.db')
let database: Awaited<ReturnType<typeof openUpgradedSqlite>>

beforeAll(async () => {
  database = await openUpgradedSqlite(dbFile)
})

afterAll(async () => {
  await closeSqlite(database)
  fs.rmSync(path.dirname(dbFile), { recursive: true, force: true })
})

describe('readings from before the family was recorded', () => {
  it('are filed under the family their monitor is probed over', async () => {
    for (const [id, host, version, resolved] of [
      ['v6-address', '2001:db8::1', 'auto', null],
      ['pinned', 'example.org', 'ipv6', null],
      ['resolved', 'example.net', 'auto', '203.0.113.7'],
      ['unknown', 'example.edu', 'auto', null],
    ]) {
      await runSql(
        database,
        `INSERT INTO targets (id, name, host, probe_type, interval, status, created_at, updated_at, ip_version, resolved_address)
         VALUES (?, ?, ?, 'ping', 60, 'active', 0, 0, ?, ?)`,
        [id, id, host, version, resolved]
      )
      await runSql(database, 'INSERT INTO measurements (id, target_id, timestamp, success) VALUES (?, ?, 1, 1)', [id, id])
    }
    // Done once, as the database is opened: one from before the column has never been marked as done.
    await runSql(database, "DELETE FROM settings WHERE key = 'upgrade.families-backfilled'")
    await closeSqlite(database)
    database = await openUpgradedSqlite(dbFile)

    // A name that was never resolved gives nothing to go on, so it is left alone.
    expect(await allSql(database, 'SELECT id, family FROM measurements ORDER BY id')).toEqual([
      { id: 'pinned', family: 6 }, { id: 'resolved', family: 4 }, { id: 'unknown', family: null }, { id: 'v6-address', family: 6 },
    ])
  })
})
