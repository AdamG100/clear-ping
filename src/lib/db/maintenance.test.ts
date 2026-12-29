import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const dbFile = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'clearping-maintenance-')), 'test.db')
process.env.CLEARPING_DB_PATH = dbFile
process.env.CLEARPING_RETENTION_DAYS = '30'

const { initDatabase, closeDatabase, getDatabase } = await import('./open')
const { createTarget } = await import('./database')
const {
  runMaintenance,
  getMaintenanceHistory,
  getMaintenanceSettings,
  saveMaintenanceSettings,
  parseMaintenanceSettings,
  nextRunAfter,
  describeSchedule,
  nextScheduledRun,
} = await import('./maintenance')

async function exec(sql: string, params: unknown[] = []): Promise<void> {
  const db = await getDatabase()
  await db.run(sql, params)
}

async function count(sql: string, params: unknown[] = []): Promise<number> {
  const db = await getDatabase()
  return Object.values((await db.get<Record<string, number>>(sql, params))!)[0]
}

async function addTarget(id: string, group?: string) {
  await createTarget({ id, name: id, host: `${id}.example`, probeType: 'ping', interval: 60, status: 'active', group })
}

async function addMeasurement(targetId: string, timestamp: number) {
  await exec('INSERT INTO measurements (target_id, timestamp, latency, success) VALUES (?, ?, 5, 1)', [targetId, timestamp])
}

beforeAll(async () => {
  await initDatabase()
})

afterAll(async () => {
  await closeDatabase()
  fs.rmSync(path.dirname(dbFile), { recursive: true, force: true })
})

const step = (report: Awaited<ReturnType<typeof runMaintenance>>, id: string) => report!.steps.find(item => item.id === id)!

describe('a run', () => {
  it('leaves a database that is in order as it was, and reports no problems', async () => {
    await addTarget('fine', 'Home')
    await addMeasurement('fine', Date.now())

    const report = await runMaintenance('manual')

    expect(report!.ok).toBe(true)
    expect(report!.removed).toBe(0)
    expect(await count('SELECT COUNT(*) FROM measurements')).toBe(1)
    expect(report!.steps.map(item => item.id)).toEqual([
      'integrity', 'groups', 'clock', 'retention', 'database', 'scheduler',
    ])
  })

  it('cannot have history left behind by a monitor that is gone', async () => {
    await expect(addMeasurement('ghost', Date.now())).rejects.toThrow(/foreign key/)
    await addTarget('going')
    await addMeasurement('going', Date.now())
    await exec(`DELETE FROM targets WHERE id = 'going'`)
    expect(await count(`SELECT COUNT(*) FROM measurements WHERE target_id = 'going'`)).toBe(0)
  })

  it('puts back a group a target is in, and the ones above it, and drops saved positions of groups that are gone', async () => {
    await addTarget('nested', 'Lab/Rack/Top')
    await exec(`DELETE FROM target_groups WHERE group_name IN ('Lab', 'Lab/Rack', 'Lab/Rack/Top')`)
    await exec(`INSERT INTO group_orders (group_name, sort_order) VALUES ('Vanished', 3), ('Home', 1) ON CONFLICT (group_name) DO UPDATE SET sort_order = excluded.sort_order`)

    const report = await runMaintenance('manual')

    expect(step(report, 'groups').status).toBe('fixed')
    expect(await count(`SELECT COUNT(*) FROM target_groups WHERE group_name IN ('Lab', 'Lab/Rack', 'Lab/Rack/Top')`)).toBe(3)
    expect(await count(`SELECT COUNT(*) FROM group_orders WHERE group_name = 'Vanished'`)).toBe(0)
    expect(await count(`SELECT COUNT(*) FROM group_orders WHERE group_name = 'Home'`)).toBe(1)
  })

  it('leaves an empty group somebody made', async () => {
    await exec(`INSERT INTO target_groups (group_name) VALUES ('Planned') ON CONFLICT DO NOTHING`)
    await runMaintenance('manual')
    expect(await count(`SELECT COUNT(*) FROM target_groups WHERE group_name = 'Planned'`)).toBe(1)
  })

  it('makes a target marked as probed in the future due again', async () => {
    await exec('UPDATE targets SET last_probe_at = ? WHERE id = ?', [Date.now() + 24 * 60 * 60 * 1000, 'fine'])
    const report = await runMaintenance('manual')
    expect(step(report, 'clock').status).toBe('fixed')
    expect(await count(`SELECT last_probe_at FROM targets WHERE id = 'fine'`)).toBe(0)
  })

  it('removes measurements past the retention window and keeps the rest', async () => {
    await addMeasurement('fine', Date.now() - 40 * 24 * 60 * 60 * 1000)
    await addMeasurement('fine', Date.now() - 5 * 24 * 60 * 60 * 1000)

    const report = await runMaintenance('manual')

    expect(step(report, 'retention').removed).toBe(1)
    const cutoff = Date.now() - 30 * 24 * 60 * 60 * 1000
    expect(await count('SELECT COUNT(*) FROM measurements WHERE timestamp < ?', [cutoff])).toBe(0)
    expect(await count(`SELECT COUNT(*) FROM measurements WHERE target_id = 'fine' AND timestamp < ?`, [Date.now() - 4 * 24 * 60 * 60 * 1000])).toBe(1)
  })

  it('does not run twice at once', async () => {
    const [first, second] = await Promise.all([runMaintenance('manual'), runMaintenance('manual')])
    expect([first, second].filter(report => report === null)).toHaveLength(1)
  })

  it('keeps the last ten runs, newest first', async () => {
    for (let i = 0; i < 12; i++) await runMaintenance('schedule')
    const history = await getMaintenanceHistory()
    expect(history).toHaveLength(10)
    expect(history[0].startedAt).toBeGreaterThanOrEqual(history[1].startedAt)
  })
})

describe('the settings', () => {
  const valid = { enabled: true, frequency: 'weekly', hour: 4, weekday: 2, alertId: null, notify: 'problems', reclaimSpace: false }

  it('start with a run every Sunday at three', async () => {
    expect(await getMaintenanceSettings()).toMatchObject({ enabled: true, frequency: 'weekly', weekday: 0, hour: 3 })
    expect(await nextScheduledRun()).not.toBeNull()
  })

  it('are saved and read back', async () => {
    const parsed = parseMaintenanceSettings(valid)
    if (!parsed.ok) throw new Error(parsed.error)
    await saveMaintenanceSettings(parsed.settings)
    expect(await getMaintenanceSettings()).toMatchObject(valid)
    expect(await nextScheduledRun()).not.toBeNull()
  })

  it.each([
    [{ ...valid, enabled: 'yes' }],
    [{ ...valid, frequency: 'hourly' }],
    [{ ...valid, hour: 24 }],
    [{ ...valid, hour: 1.5 }],
    [{ ...valid, weekday: 7 }],
    [{ ...valid, alertId: 5 }],
    [{ ...valid, notify: 'sometimes' }],
    [{ ...valid, reclaimSpace: 1 }],
    [null],
  ])('refuse %j', input => {
    expect(parseMaintenanceSettings(input).ok).toBe(false)
  })
})

describe('when it is next due', () => {
  const at = (iso: string) => new Date(iso).getTime()

  // 10 March 2026 is a Tuesday.
  it('is the same hour the next day for a daily run', () => {
    const next = nextRunAfter(at('2026-03-10T03:00:30'), { frequency: 'daily', hour: 3, weekday: 0 })
    expect(new Date(next).getDate()).toBe(11)
    expect(new Date(next).getHours()).toBe(3)
  })

  it('is the next of the day chosen for a weekly one', () => {
    const next = nextRunAfter(at('2026-03-10T09:00:00'), { frequency: 'weekly', hour: 3, weekday: 0 })
    expect(new Date(next).getDate()).toBe(15)
    expect(new Date(next).getHours()).toBe(3)
  })

  it('is later the same day when the hour has not come yet', () => {
    const next = nextRunAfter(at('2026-03-10T01:00:00'), { frequency: 'weekly', hour: 3, weekday: 2 })
    expect(new Date(next).getDate()).toBe(10)
  })

  it('is the first of the day chosen in the next month for a monthly one', () => {
    const next = new Date(nextRunAfter(at('2026-03-10T09:00:00'), { frequency: 'monthly', hour: 3, weekday: 0 }))
    expect([next.getMonth(), next.getDate()]).toEqual([3, 5])
  })
})

describe('describing the schedule for the Activity record', () => {
  const base = { enabled: true, frequency: 'weekly' as const, hour: 3, weekday: 0, alertId: null, notify: 'problems' as const, reclaimSpace: false }

  it('says the day and time, and whether space is reclaimed', () => {
    expect(describeSchedule(base)).toBe('weekly on Sunday at 03:00')
    expect(describeSchedule({ ...base, frequency: 'daily', hour: 14 })).toBe('daily at 14:00')
    expect(describeSchedule({ ...base, frequency: 'monthly', weekday: 2, reclaimSpace: true })).toBe('monthly on the first Tuesday at 03:00, reclaiming disk space')
  })

  it('says when the schedule is off', () => {
    expect(describeSchedule({ ...base, enabled: false })).toBe('schedule off')
  })
})
