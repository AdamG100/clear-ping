import { afterAll, describe, expect, it } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const dbFile = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'clearping-upgrade-progress-')), 'test.db')
process.env.CLEARPING_DB_PATH = dbFile

const { initDatabase, closeDatabase, getUpgradeHistory } = await import('./open')
const { databaseFailed, databaseOpening, databaseOpeningAgain, DatabaseProblem, stepDone, stepProgress, stepsPlanned, stepStarted, upgradeProgress } = await import('./upgrade-progress')

afterAll(async () => {
  await closeDatabase()
})

describe('saying what opening the database is doing', () => {
  it('is opening until the database is ready, and a new one is not an upgrade', async () => {
    const opening = initDatabase()
    expect(databaseOpening()).toBe(true)
    await opening

    const progress = upgradeProgress()
    expect(progress.phase).toBe('ready')
    expect(progress.steps).toEqual([])
    expect(progress.moving).toBeUndefined()
    expect(await getUpgradeHistory()).toEqual([])
  })

  it('lists what is to come, says how far through each is, and marks the one it stopped in', () => {
    databaseOpeningAgain()
    stepsPlanned([{ id: 'a', label: 'First' }, { id: 'b', label: 'Second' }, { id: 'c', label: 'Third' }])
    stepStarted('a', 'First')
    stepDone('a')
    stepStarted('b', 'Second', 10)
    stepProgress('b', 4)
    databaseFailed(new DatabaseProblem('db.example.net:5432 is full', 'There is not enough free disk space.'))

    const progress = upgradeProgress()
    expect(progress.steps.map(step => step.status)).toEqual(['done', 'failed', 'waiting'])
    expect(progress.steps[1]).toMatchObject({ done: 4, total: 10 })
    expect(progress).toMatchObject({ phase: 'failed', reason: 'There is not enough free disk space.' })
  })

  it('gives no reason to show for a fault nobody was told how to put into words', () => {
    databaseOpeningAgain()
    databaseFailed(new Error('/data/clearping.db is broken'))
    expect(upgradeProgress().reason).toBeUndefined()
    expect(upgradeProgress().error).toBe('/data/clearping.db is broken')
  })
})
