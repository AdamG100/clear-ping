import { cleanOldTraceroutes } from '../traceroute/store';
import type { Database } from './connection';
import { cleanOldMeasurements } from './database';
import { retention } from './retention';
import { getDatabase } from './open';
import { getAlert } from '../alerts/store';
import { sendNotification } from '../alerts/apprise';
import { groupWithAncestors, isWithinGroup, normalizeGroupPath } from '../targets/group-path';
import { getScheduler } from '../scheduler';
import { getJsonSetting, setJsonSetting } from '../security/settings-store';
import { plainNotification, type AlertNotification } from '../alerts/message';
import { getNotificationSender } from '../alerts/sender';

/**
 * Maintenance: clearing out what no longer belongs, and checking that what
 * ClearPing keeps itself on is in order.
 *
 * Deleting a monitor takes everything kept for it along, by the tables' own
 * rules, so nothing here looks for rows whose monitor has gone. What is left to
 * put right is what no rule covers: a group a monitor is in that is not on the
 * list of groups, a time from a clock that was wrong, readings past their
 * retention, and the database's own upkeep.
 *
 * It runs by hand from Settings, and on a schedule. Each step stands alone: one
 * that fails is reported and the rest still run.
 */

export type MaintenanceFrequency = 'daily' | 'weekly' | 'monthly';
/** Whether a run's report is sent through the chosen alert only when something was wrong, or after every run. */
export type MaintenanceNotify = 'problems' | 'always';

export interface MaintenanceSettings {
  enabled: boolean;
  frequency: MaintenanceFrequency;
  /** The hour of the day it starts, 0 to 23, by the clock of the machine ClearPing runs on. */
  hour: number;
  /** The day a weekly run starts on, 0 (Sunday) to 6; a monthly one starts on the first such day of the month. */
  weekday: number;
  /** The alert whose notification destinations are sent the report. Null: shown here only. */
  alertId: string | null;
  notify: MaintenanceNotify;
  /**
   * Rewrite tables to give back to the disk the space deleted rows leave in
   * them. Off by default: a table cannot be used while it is rewritten, so
   * readings and the dashboard wait, and it needs room for a second copy.
   */
  reclaimSpace: boolean;
  /** When these settings were last changed: a schedule counts from there until it has run once. */
  updatedAt: number;
}

/** On unless turned off: every Sunday at 03:00, when hardly anyone is looking. */
export const DEFAULT_MAINTENANCE: MaintenanceSettings = {
  enabled: true,
  frequency: 'weekly',
  hour: 3,
  weekday: 0,
  alertId: null,
  notify: 'problems',
  reclaimSpace: false,
  updatedAt: 0,
};

export type StepStatus = 'ok' | 'fixed' | 'problem' | 'skipped';

export interface MaintenanceStep {
  id: string;
  label: string;
  status: StepStatus;
  /** What was found and done, in words fit for the person running it. */
  detail: string;
  /** Rows taken away by this step. */
  removed: number;
}

export interface MaintenanceReport {
  startedAt: number;
  finishedAt: number;
  trigger: 'manual' | 'schedule';
  /** No step reported a problem. Things fixed along the way are not problems. */
  ok: boolean;
  steps: MaintenanceStep[];
  removed: number;
  /** How sending the report through the chosen alert went; absent where it was not sent. */
  notified?: { ok: boolean; detail?: string };
}

const SETTINGS_KEY = 'maintenance.settings';
const HISTORY_KEY = 'maintenance.history';
const KEEP_RUNS = 10;

// ─── Settings ───────────────────────────────────────────────────────────────

export async function getMaintenanceSettings(): Promise<MaintenanceSettings> {
  const stored = await getJsonSetting<Partial<MaintenanceSettings>>(SETTINGS_KEY);
  return { ...DEFAULT_MAINTENANCE, ...(stored ?? {}) };
}

/** Checked field by field: whatever is not valid is refused, not quietly changed. */
export function parseMaintenanceSettings(input: unknown): { ok: true; settings: Omit<MaintenanceSettings, 'updatedAt'> } | { ok: false; error: string } {
  const body = (input ?? {}) as Record<string, unknown>;
  if (typeof body.enabled !== 'boolean') return { ok: false, error: 'Say whether the schedule is on' };
  if (body.frequency !== 'daily' && body.frequency !== 'weekly' && body.frequency !== 'monthly') {
    return { ok: false, error: 'The schedule is daily, weekly or monthly' };
  }
  if (!Number.isInteger(body.hour) || (body.hour as number) < 0 || (body.hour as number) > 23) {
    return { ok: false, error: 'The hour is a whole number from 0 to 23' };
  }
  // Settings saved before there was a day to choose run on Sundays.
  const weekday = body.weekday ?? 0;
  if (!Number.isInteger(weekday) || (weekday as number) < 0 || (weekday as number) > 6) {
    return { ok: false, error: 'The day is a whole number from 0 (Sunday) to 6' };
  }
  if (body.alertId !== null && (typeof body.alertId !== 'string' || !body.alertId)) {
    return { ok: false, error: 'Choose an alert, or none' };
  }
  if (body.notify !== 'problems' && body.notify !== 'always') return { ok: false, error: 'Choose when the report is sent' };
  if (typeof body.reclaimSpace !== 'boolean') return { ok: false, error: 'Say whether to reclaim space' };

  return {
    ok: true,
    settings: {
      enabled: body.enabled,
      frequency: body.frequency,
      hour: body.hour as number,
      weekday: weekday as number,
      alertId: body.alertId as string | null,
      notify: body.notify,
      reclaimSpace: body.reclaimSpace,
    },
  };
}

export async function saveMaintenanceSettings(settings: Omit<MaintenanceSettings, 'updatedAt'>): Promise<MaintenanceSettings> {
  const saved = { ...settings, updatedAt: Date.now() };
  await setJsonSetting(SETTINGS_KEY, saved);
  return saved;
}

const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

/** The schedule in a few words, for the Activity record: "weekly on Sunday at 03:00, reclaiming disk space". */
export function describeSchedule(settings: Omit<MaintenanceSettings, 'updatedAt'>): string {
  const time = `${String(settings.hour).padStart(2, '0')}:00`;
  const when =
    settings.frequency === 'daily'
      ? `daily at ${time}`
      : settings.frequency === 'weekly'
        ? `weekly on ${DAY_NAMES[settings.weekday]} at ${time}`
        : `monthly on the first ${DAY_NAMES[settings.weekday]} at ${time}`;
  return `${settings.enabled ? when : 'schedule off'}${settings.reclaimSpace ? ', reclaiming disk space' : ''}`;
}

export async function getMaintenanceHistory(): Promise<MaintenanceReport[]> {
  const stored = await getJsonSetting<MaintenanceReport[]>(HISTORY_KEY);
  return Array.isArray(stored) ? stored : [];
}

// ─── When it is due ─────────────────────────────────────────────────────────

/**
 * The next time the schedule starts a run after `from`: the last run, or the
 * moment the schedule began counting. Always on the hour chosen: every day,
 * every week on the day chosen, or the first such day of each month.
 */
export function nextRunAfter(from: number, settings: Pick<MaintenanceSettings, 'frequency' | 'hour' | 'weekday'>): number {
  const at = new Date(from);
  at.setHours(settings.hour, 0, 0, 0);
  const fits = () =>
    settings.frequency === 'daily' ||
    (at.getDay() === settings.weekday && (settings.frequency === 'weekly' || at.getDate() <= 7));
  while (at.getTime() <= from || !fits()) at.setDate(at.getDate() + 1);
  return at.getTime();
}

/** When the schedule will next run, or null while it is off. */
export async function nextScheduledRun(): Promise<number | null> {
  const settings = await getMaintenanceSettings();
  if (!settings.enabled) return null;
  const last = (await getMaintenanceHistory())[0];
  // Never run: from when the schedule was turned on, or, left at the default,
  // from when this server started checking it.
  return nextRunAfter(last?.startedAt ?? (settings.updatedAt || (state().since ??= Date.now())), settings);
}

// ─── The steps ──────────────────────────────────────────────────────────────

const plural = (count: number, one: string, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;

const megabytes = (bytes: number) => `${(bytes / 1024 / 1024).toFixed(bytes < 10 * 1024 * 1024 ? 1 : 0)} MB`;

interface TableSpace {
  name: string;
  bytes: number;
  /** About how much of it holds nothing. */
  empty: number;
}

/**
 * How much of each table is empty space: its size, less what its rows take
 * going by the statistics (each value's width, and a row's own overhead). Good
 * to within a tenth or so, which is all that deciding to rewrite one needs.
 */
async function tableSpaces(db: Database): Promise<TableSpace[]> {
  const rows = await db.all<{ name: string; bytes: number; used: number }>(
    `SELECT c.relname AS name, pg_relation_size(c.oid) AS bytes,
            GREATEST(c.reltuples, 0)::float8 * (36 + COALESCE(SUM((1 - s.null_frac) * s.avg_width), 0))::float8 AS used
     FROM pg_class c LEFT JOIN pg_stats s ON s.schemaname = c.relnamespace::regnamespace::text AND s.tablename = c.relname
     WHERE c.relkind = 'r' AND c.relnamespace = current_schema()::text::regnamespace
     GROUP BY c.oid, c.relname, c.reltuples`
  );
  return rows.map(({ name, bytes, used }) => ({ name, bytes, empty: Math.max(0, bytes - used) }));
}

interface StepContext {
  db: Database;
  settings: MaintenanceSettings;
}

interface Step {
  id: string;
  label: string;
  work: (context: StepContext) => Promise<Omit<MaintenanceStep, 'id' | 'label'>>;
}

const STEPS: Step[] = [
  {
    id: 'integrity',
    label: 'Check the database',
    work: async ({ db }) => {
      // Every page has a checksum, looked at whenever it is read. A page
      // nothing has asked for in months is only found to be damaged by reading
      // it, so each table is read from end to end.
      const damaged: string[] = [];
      for (const { name } of await tableSpaces(db)) {
        try {
          await db.transaction(async tx => {
            for (const way of ['enable_indexscan', 'enable_indexonlyscan', 'enable_bitmapscan']) await tx.run(`SET LOCAL ${way} = off`);
            await tx.get(`SELECT COUNT(*) FROM "${name}"`);
          });
        } catch (error) {
          damaged.push(`${name}: ${error instanceof Error ? error.message : String(error)}`);
        }
      }
      if (damaged.length === 0) return { status: 'ok', detail: 'No damage found.', removed: 0 };
      // Nothing here can repair a file; it can only say so, while there is
      // still a backup that predates it.
      return {
        status: 'problem',
        detail: `PostgreSQL reports damage: ${damaged.slice(0, 3).join('; ')}. Restore from a backup if readings or the dashboard start failing.`,
        removed: 0,
      };
    },
  },
  {
    id: 'groups',
    label: 'Groups and their saved order',
    work: async ({ db }) => {
      const inUse = (await db.all<{ group_name: string }>(`SELECT DISTINCT group_name FROM targets WHERE group_name IS NOT NULL AND group_name != ''`))
        .map(row => normalizeGroupPath(row.group_name))
        .filter(Boolean);
      const known = new Set((await db.all<{ group_name: string }>('SELECT group_name FROM target_groups')).map(row => row.group_name));

      // A group a target is in has to be a group that exists, with each group
      // above it, or the sidebar has a target with no place to show.
      let added = 0;
      for (const group of inUse) {
        for (const path of groupWithAncestors(group)) {
          if (known.has(path)) continue;
          await db.run('INSERT INTO target_groups (group_name) VALUES (?) ON CONFLICT DO NOTHING', [path]);
          known.add(path);
          added++;
        }
      }

      // A saved position for a group that is gone and has nothing in it.
      let removed = 0;
      for (const { group_name: name } of await db.all<{ group_name: string }>('SELECT group_name FROM group_orders')) {
        if (known.has(name) || inUse.some(group => isWithinGroup(group, name))) continue;
        removed += await db.run('DELETE FROM group_orders WHERE group_name = ?', [name]);
      }

      if (added === 0 && removed === 0) return { status: 'ok', detail: 'Every group is in order.', removed: 0 };
      const parts = [];
      if (added) parts.push(`restored ${plural(added, 'missing group')}`);
      if (removed) parts.push(`removed ${plural(removed, 'saved position')} for groups that are gone`);
      return { status: 'fixed', detail: `${parts.join(' and ')}.`.replace(/^./, c => c.toUpperCase()), removed };
    },
  },
  {
    id: 'clock',
    label: 'Monitors marked as measured in the future',
    work: async ({ db }) => {
      // A clock that was wrong, then corrected, leaves a last-probe time that
      // is still to come: the target is not probed until it arrives.
      const fixed = await db.run('UPDATE targets SET last_probe_at = 0 WHERE last_probe_at > ?', [Date.now() + 5 * 60 * 1000]);
      return fixed === 0
        ? { status: 'ok', detail: 'Every monitor is due when it should be.', removed: 0 }
        : { status: 'fixed', detail: `${plural(fixed, 'monitor')} had ${fixed === 1 ? 'its' : 'their'} last reading dated in the future, so no new reading would have been taken until then. They are due now.`, removed: 0 };
    },
  },
  {
    id: 'retention',
    label: 'Readings and routes past their retention',
    work: async () => {
      const { readings: days, summaries } = retention();
      if (days === null) {
        return { status: 'skipped', detail: 'Retention is off (CLEARPING_RETENTION_DAYS is 0), so everything is kept.', removed: 0 };
      }
      const measurements = await cleanOldMeasurements(days);
      const routes = await cleanOldTraceroutes(days);
      const removed = measurements + routes;
      return removed === 0
        ? { status: 'ok', detail: `Nothing is older than ${plural(days, 'day')}.`, removed }
        : {
            status: 'fixed',
            detail: `Removed ${plural(measurements, 'reading')} and ${plural(routes, 'saved route')} older than ${plural(days, 'day')}.${summaries === undefined || measurements === 0 ? '' : ' A summary of each hour of the readings is kept.'}`,
            removed,
          };
    },
  },
  {
    id: 'database',
    label: 'Database upkeep',
    work: async ({ db, settings }) => {
      // Makes the room deleted rows took free to use again, and refreshes the
      // statistics that queries are planned by. PostgreSQL does both by itself
      // as it goes; this is for what it has not come to yet.
      await db.run('VACUUM (ANALYZE)');

      const wasteful = (await tableSpaces(db)).filter(table => table.empty > 50 * 1024 * 1024 && table.empty > table.bytes * 0.25);
      const reclaimable = wasteful.reduce((sum, table) => sum + table.empty, 0);
      if (reclaimable === 0) return { status: 'ok', detail: 'Tidied and optimised.', removed: 0 };
      if (!settings.reclaimSpace) {
        return {
          status: 'ok',
          detail: `Tidied and optimised. About ${megabytes(reclaimable)} is empty space, which new readings will use; turn on "Reclaim disk space" to give it back to the disk instead.`,
          removed: 0,
        };
      }
      for (const { name } of wasteful) await db.run(`VACUUM (FULL, ANALYZE) "${name}"`);
      return { status: 'fixed', detail: `Tidied and optimised, and gave back about ${megabytes(reclaimable)} of disk space.`, removed: 0 };
    },
  },
  {
    id: 'scheduler',
    label: 'Reading scheduler',
    work: async () => {
      const scheduler = getScheduler();
      if (!scheduler.getStatus().isRunning) {
        return { status: 'skipped', detail: 'Readings are taken by a separate prober process here; it refreshes its own list of monitors.', removed: 0 };
      }
      // So what it is probing is what is in the database, whatever changed it.
      await scheduler.reloadTargets();
      const { targetCount } = scheduler.getStatus();
      return { status: 'ok', detail: `Reloaded: ${plural(targetCount, 'monitor')} being measured.`, removed: 0 };
    },
  },
];

// ─── Running it ─────────────────────────────────────────────────────────────

export interface MaintenanceProgress {
  startedAt: number;
  /** The id of the step under way. */
  step: string;
  /** The steps finished so far, in order, with how each went. */
  finished: MaintenanceStep[];
  total: number;
}

/** Every step a run goes through, in order: what the page lists before they have run. */
export const MAINTENANCE_STEPS = STEPS.map(({ id, label }) => ({ id, label }));

/** Held on globalThis: route handlers are bundled apart, and a module-local flag would not be shared. */
const STATE_KEY = Symbol.for('clearping.maintenance');
type State = { running: MaintenanceProgress | null; timer?: NodeJS.Timeout; since?: number };
const state = (): State => {
  const store = globalThis as typeof globalThis & { [STATE_KEY]?: State };
  return (store[STATE_KEY] ??= { running: null });
};

/** What a run in progress has got to, or null when none is. */
export function maintenanceProgress(): MaintenanceProgress | null {
  return state().running;
}

function notificationFor(report: MaintenanceReport): AlertNotification {
  return plainNotification(
    report.ok ? 'ClearPing maintenance finished' : 'ClearPing maintenance found a problem',
    `${report.ok ? 'Maintenance ran without problems.' : 'Maintenance ran and something needs a look.'} ${plural(report.removed, 'row')} removed.`,
    report.steps.filter(step => step.status === 'problem' || step.status === 'fixed').map(step => [step.label, step.detail]),
    report.ok ? 'success' : 'failure'
  );
}

/** Send the report where the chosen alert sends its own. */
async function notify(settings: MaintenanceSettings, report: MaintenanceReport): Promise<MaintenanceReport['notified']> {
  if (!settings.alertId) return undefined;
  if (settings.notify === 'problems' && report.ok) return undefined;

  const alert = await getAlert(settings.alertId);
  if (!alert) return { ok: false, detail: 'The alert chosen for the report no longer exists.' };
  if (alert.notifyUrls.length === 0) return { ok: false, detail: 'The alert chosen for the report has nowhere to send to.' };

  const result = await sendNotification(alert.notifyUrls, notificationFor(report), await getNotificationSender());
  return { ok: result.ok, detail: result.detail };
}

/**
 * Run every step. Returns null, and does nothing, where a run is already
 * under way: two at once would be doing the same deletes against each other.
 */
export async function runMaintenance(trigger: MaintenanceReport['trigger']): Promise<MaintenanceReport | null> {
  const current = state();
  if (current.running) return null;
  const startedAt = Date.now();
  const steps: MaintenanceStep[] = [];
  current.running = { startedAt, step: STEPS[0].id, finished: [], total: STEPS.length };

  try {
    const db = await getDatabase();
    const settings = await getMaintenanceSettings();

    for (const step of STEPS) {
      current.running = { startedAt, step: step.id, finished: [...steps], total: STEPS.length };
      try {
        steps.push({ id: step.id, label: step.label, ...(await step.work({ db, settings })) });
      } catch (error) {
        // One step failing is that step's problem; the others still run.
        console.error(`[Maintenance] ${step.label} failed:`, error);
        steps.push({
          id: step.id,
          label: step.label,
          status: 'problem',
          detail: `Could not be done: ${error instanceof Error ? error.message : String(error)}`,
          removed: 0,
        });
      }
    }

    const report: MaintenanceReport = {
      startedAt,
      finishedAt: Date.now(),
      trigger,
      ok: steps.every(step => step.status !== 'problem'),
      steps,
      removed: steps.reduce((sum, step) => sum + step.removed, 0),
    };

    try {
      const notified = await notify(settings, report);
      if (notified) report.notified = notified;
    } catch (error) {
      report.notified = { ok: false, detail: error instanceof Error ? error.message : String(error) };
    }

    await setJsonSetting(HISTORY_KEY, [report, ...(await getMaintenanceHistory())].slice(0, KEEP_RUNS));
    console.log(
      `[Maintenance] ${trigger} run done: ${report.ok ? 'no problems' : 'problems found'}, ${plural(report.removed, 'row')} removed`
    );
    return report;
  } finally {
    current.running = null;
  }
}

// ─── The schedule ───────────────────────────────────────────────────────────

const CHECK_EVERY_MS = 60 * 1000;

async function runIfDue(): Promise<void> {
  if (state().running) return;
  const due = await nextScheduledRun();
  if (due !== null && Date.now() >= due) await runMaintenance('schedule');
}

/** Start checking, once a minute, whether the schedule is due. Safe to call more than once. */
export function startMaintenanceSchedule(): void {
  const current = state();
  if (current.timer) return;
  current.timer = setInterval(() => {
    runIfDue().catch(error => console.error('[Maintenance] Scheduled run failed:', error));
  }, CHECK_EVERY_MS);
  // Not what keeps the process alive.
  current.timer.unref?.();
  console.log('[Maintenance] Schedule check started');
}
