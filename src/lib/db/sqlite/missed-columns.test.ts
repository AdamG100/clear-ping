import { describe, expect, it } from 'vitest'
import sqlite3 from 'sqlite3'
import { missedAlertColumns } from './migrations'

function open(): Promise<sqlite3.Database> {
  return new Promise((resolve, reject) => {
    const database = new sqlite3.Database(':memory:', error => (error ? reject(error) : resolve(database)))
  })
}

function all<T>(database: sqlite3.Database, sql: string): Promise<T[]> {
  return new Promise((resolve, reject) => database.all(sql, (error, rows) => (error ? reject(error) : resolve(rows as T[]))))
}

function exec(database: sqlite3.Database, sql: string): Promise<void> {
  return new Promise((resolve, reject) => database.exec(sql, error => (error ? reject(error) : resolve())))
}

const columnsOf = async (database: sqlite3.Database) => (await all<{ name: string }>(database, 'PRAGMA table_info(alerts)')).map(column => column.name)

describe('alert columns some databases never got', () => {
  it('adds them to a database that skipped them, keeping its alerts', async () => {
    const database = await open()
    await exec(database, "CREATE TABLE alerts (id TEXT PRIMARY KEY, name TEXT); INSERT INTO alerts VALUES ('a1', 'Anything down')")
    await missedAlertColumns(database)
    expect(await columnsOf(database)).toEqual(expect.arrayContaining(['probe_agent_offline', 'probe_spread']))
    expect(await all(database, 'SELECT id, name, probe_agent_offline, probe_spread FROM alerts')).toEqual([
      { id: 'a1', name: 'Anything down', probe_agent_offline: 0, probe_spread: null },
    ])
  })

  it('leaves a database that has them as it is', async () => {
    const database = await open()
    await exec(database, 'CREATE TABLE alerts (id TEXT PRIMARY KEY, probe_agent_offline INTEGER NOT NULL DEFAULT 0, probe_spread TEXT)')
    await missedAlertColumns(database)
    expect(await columnsOf(database)).toEqual(['id', 'probe_agent_offline', 'probe_spread'])
  })
})
