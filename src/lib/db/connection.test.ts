import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { numberedParams, storable, type Database } from './connection'
import { closeDatabase, initDatabase } from './open'

describe('writing a query with ? for each value', () => {
  it('numbers them in order', () => {
    expect(numberedParams('SELECT * FROM a WHERE b = ? AND c IN (?, ?)')).toBe('SELECT * FROM a WHERE b = $1 AND c IN ($2, $3)')
  })

  it('leaves one inside text, a quoted name or a comment alone', () => {
    expect(numberedParams(`SELECT 'why?', 'it''s?', "odd?" -- really?\nWHERE a = ?`)).toBe(`SELECT 'why?', 'it''s?', "odd?" -- really?\nWHERE a = $1`)
  })

  it('stores what PostgreSQL would refuse as the nearest thing to it', () => {
    expect(['a\0b', undefined, true, false, NaN, Infinity, 1.5, null].map(storable)).toEqual(['ab', null, 1, 0, null, null, 1.5, null])
  })
})

describe('transactions', () => {
  let db: Database
  const kept = async () => (await db.all<{ key: string }>(`SELECT key FROM settings WHERE key LIKE 'test.%' ORDER BY key`)).map(row => row.key)
  const add = (on: Database, key: string) => on.run('INSERT INTO settings (key, value) VALUES (?, ?)', [`test.${key}`, 'x'])

  beforeAll(async () => { db = await initDatabase() })
  afterAll(closeDatabase)

  it('keeps nothing of one that fails', async () => {
    await expect(db.transaction(async tx => { await add(tx, 'lost'); throw new Error('stop') })).rejects.toThrow('stop')
    expect(await kept()).toEqual([])
  })

  it('lets one inside another fail alone', async () => {
    await db.transaction(async tx => {
      await add(tx, 'a')
      await tx.transaction(async inner => { await add(inner, 'b'); await add(inner, 'a') }).catch(() => {})
      await tx.transaction(inner => add(inner, 'c'))
    })
    expect(await kept()).toEqual(['test.a', 'test.c'])
  })

  it('does both of two that wait for each other', async () => {
    await db.run(`INSERT INTO settings (key, value) VALUES ('n.1', '0'), ('n.2', '0')`)
    const raise = (tx: Database, key: string) => tx.run(`UPDATE settings SET value = (value::int + 1)::text WHERE key = ?`, [key])
    const both = (first: string, second: string) => db.transaction(async tx => {
      await raise(tx, first)
      await new Promise(resolve => setTimeout(resolve, 100))
      await raise(tx, second)
    })
    await Promise.all([both('n.1', 'n.2'), both('n.2', 'n.1')])
    expect(await db.all(`SELECT value FROM settings WHERE key LIKE 'n.%'`)).toEqual([{ value: '2' }, { value: '2' }])
  })
})
