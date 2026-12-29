import fs from 'node:fs';
import type sqlite3 from 'sqlite3';
import type { Database } from '../connection';
import { storable } from '../connection';
import { MEASUREMENT_INDEXES, SCHEMA_VERSION } from '../schema';
import { DatabaseProblem, noteMoving, noteVersions, stepDone, stepProgress, stepsPlanned, stepStarted, upgradeProgress } from '../upgrade-progress';
import { moveLegacyAccounts } from './legacy-accounts';
import { allSql, closeSqlite, openUpgradedSqlite, runSql } from './open';

/**
 * Bringing everything over from the SQLite database, once, at the first start
 * with PostgreSQL.
 *
 * The SQLite file is brought up to the last shape it had, and then every table
 * is copied in one transaction together with the note that it was done. So
 * whatever goes wrong on the way (a full disk, a container stopped half-way)
 * PostgreSQL is left empty and the next start begins again. What arrived is
 * counted against what was read before any of it is kept.
 *
 * The SQLite file is only ever read from here on, and is left where it is: it
 * is the way back to the version before.
 */

/** The setting that says it was done, and when. */
export const IMPORTED_KEY = 'import.sqlite';

/** Rows sent at a time. */
const BATCH_ROWS = 5000;

/** Notes about work done to the SQLite file, which mean nothing here. */
const LEFT_BEHIND_SETTINGS = new Set(['upgrade.probe-tags', 'upgrade.planner-stats', 'upgrade.families-backfilled']);

/**
 * Records of what happened, where a row PostgreSQL will not take is left out
 * and counted: one damaged reading must not keep a dashboard from starting.
 * In any other table (a monitor, an account) it stops the copy instead.
 */
const HISTORY = new Set(['measurements', 'traceroutes', 'activity', 'alert_events', 'probe_agent_outages', 'bgp_updates', 'bgp_events', 'bgp_traces', 'bgp_history']);
/** More of a history than this refused is a fault in the copying, not in a row. */
const REFUSED_AT_MOST = 0.01;

/** The tables large enough to be worth a line of their own while they are copied, in that order: the longest wait last. */
const NAMED: Record<string, string> = { traceroutes: 'traceroutes', bgp_updates: 'routing updates', measurements: 'readings' };

interface Column {
  name: string;
  type: string;
  required: boolean;
}

interface Reference {
  table: string;
  column: string;
  parent: string;
  parentColumn: string;
  /** Rows go with the row they belong to; otherwise they only point at it. */
  owned: boolean;
}

const quoted = (name: string) => `"${name.replaceAll('"', '""')}"`;
const plural = (count: number, one: string) => `${count.toLocaleString('en-US')} ${one}${count === 1 ? '' : 's'}`;

/** Whether there is an SQLite database whose contents are still to come over. */
export async function sqliteWaiting(database: Database, file: string): Promise<boolean> {
  if (!fs.existsSync(file) || fs.statSync(file).size === 0) return false;
  if (await database.get('SELECT 1 FROM settings WHERE key = ?', [IMPORTED_KEY])) return false;
  const used = await database.get<{ used: boolean }>('SELECT EXISTS (SELECT 1 FROM targets) OR EXISTS (SELECT 1 FROM "user") AS used');
  if (used?.used) {
    console.warn(`Database: ${file} is an older ClearPing database that was not brought over, because this one already has monitors or accounts in it`);
    return false;
  }
  return true;
}

/**
 * Bring everything over. `room` is a folder on the disk PostgreSQL keeps its
 * files on, where that is this machine's, to see first that it will fit.
 */
export async function importSqlite(database: Database, file: string, room?: string): Promise<void> {
  const started = Date.now();
  noteMoving();
  checkRoom(file, room);

  console.log(`Database: moving ${file} to PostgreSQL`);
  const sqlite = await openUpgradedSqlite(file);
  try {
    noteVersions(upgradeProgress().from ?? SCHEMA_VERSION - 1, SCHEMA_VERSION);
    // What is copied is the file as it is at this moment, whoever else has it open.
    await runSql(sqlite, 'BEGIN');
    const readings = await database.transaction(tx => copyEverything(sqlite, tx, file));
    console.log(`Database: moved ${plural(readings, 'reading')} and everything else to PostgreSQL in ${((Date.now() - started) / 1000).toFixed(1)}s`);
  } finally {
    await closeSqlite(sqlite).catch(error => console.warn('Database: could not close the SQLite database:', error));
  }

  // Outside the transaction, where it has to be. It also notes which pages
  // nothing has changed on, and until it has, no chart is answered from an index alone.
  stepStarted('import-statistics', LABELS['import-statistics']);
  await database.run('VACUUM (ANALYZE)');
  stepDone('import-statistics');
}

const LABELS = {
  'import-rest': 'Moving monitors, alerts, accounts and settings',
  'import-indexes': 'Building the indexes and checking everything arrived',
  'import-statistics': 'Getting PostgreSQL ready to answer quickly',
};

/** How much larger than the SQLite file PostgreSQL's copy can be, with what it needs while making it. */
const ROOM_FACTOR = 1.6;
const ROOM_AT_LEAST = 300 * 1024 * 1024;

function checkRoom(file: string, room: string | undefined): void {
  if (!room) return;
  let free: number;
  try {
    const disk = fs.statfsSync(room);
    free = disk.bavail * disk.bsize;
  } catch {
    return;
  }
  const needed = fs.statSync(file).size * ROOM_FACTOR + ROOM_AT_LEAST;
  if (free >= needed) return;
  const gb = (bytes: number) => `${(bytes / 1024 ** 3).toFixed(1)} GB`;
  const reason = `There is not enough free disk space: it needs about ${gb(needed)}, and ${gb(free)} is free.`;
  throw new DatabaseProblem(
    `ClearPing now keeps its data in PostgreSQL, and yours has to be moved. ${reason} ` +
    'Make some room and choose Try again, or go back to the version you had. Nothing was changed.',
    reason
  );
}

/** The columns of every table there is to fill, and which rows belong to which. */
async function readShape(tx: Database): Promise<{ columns: Map<string, Column[]>; references: Reference[] }> {
  const found = await tx.all<{ table: string; name: string; type: string; required: boolean }>(
    `SELECT c.relname AS table, a.attname AS name, format_type(a.atttypid, NULL) AS type, a.attnotnull AS required
     FROM pg_attribute a JOIN pg_class c ON c.oid = a.attrelid
     WHERE c.relnamespace = current_schema()::regnamespace AND c.relkind = 'r' AND a.attnum > 0 AND NOT a.attisdropped
     ORDER BY c.relname, a.attnum`
  );
  const columns = new Map<string, Column[]>();
  for (const { table, ...column } of found) {
    if (table === 'schema_version') continue;
    columns.set(table, [...(columns.get(table) ?? []), column]);
  }
  const references = await tx.all<Reference>(
    `SELECT child.relname AS table, ca.attname AS column, parent.relname AS parent, pa.attname AS "parentColumn", k.confdeltype = 'c' AS owned
     FROM pg_constraint k
     JOIN pg_class child ON child.oid = k.conrelid JOIN pg_attribute ca ON ca.attrelid = k.conrelid AND ca.attnum = k.conkey[1]
     JOIN pg_class parent ON parent.oid = k.confrelid JOIN pg_attribute pa ON pa.attrelid = k.confrelid AND pa.attnum = k.confkey[1]
     WHERE k.contype = 'f' AND k.connamespace = current_schema()::regnamespace`
  );
  return { columns, references };
}

/** The tables in an order where what a row points at is there before it. */
function parentsFirst(tables: string[], references: Reference[]): string[] {
  const order: string[] = [];
  const add = (table: string, via: string[]) => {
    if (order.includes(table) || via.includes(table)) return;
    for (const reference of references) if (reference.table === table) add(reference.parent, [...via, table]);
    order.push(table);
  };
  for (const table of tables) add(table, []);
  return order;
}

/**
 * A value as its PostgreSQL column takes it. SQLite kept whatever it was
 * given, whatever the column said: a time as a number or as text, a flag as 0
 * or 1, a fraction in a column of whole numbers.
 */
export function converted(value: unknown, column: Pick<Column, 'type' | 'required'>): unknown {
  if (value === null || value === undefined) return null;
  if (Buffer.isBuffer(value)) return converted(value.toString('utf8'), column);
  switch (column.type) {
    case 'boolean':
      return value === 1 || value === '1' || value === 'true' || value === true;
    case 'timestamp with time zone': {
      const at = new Date(typeof value === 'string' && /^\d+(\.\d+)?$/.test(value) ? Number(value) : (value as string | number));
      if (!Number.isNaN(at.getTime())) return at.toISOString();
      return column.required ? new Date(0).toISOString() : null;
    }
    case 'bigint':
    case 'integer':
    case 'smallint': {
      const number = Number(value);
      return Number.isFinite(number) ? Math.round(number) : null;
    }
    case 'double precision': {
      const number = Number(value);
      return Number.isFinite(number) ? number : null;
    }
    default:
      return storable(String(value));
  }
}

async function copyEverything(sqlite: sqlite3.Database, tx: Database, file: string): Promise<number> {
  const { columns, references } = await readShape(tx);
  const there = new Set((await allSql<{ name: string }>(sqlite, "SELECT name FROM sqlite_master WHERE type = 'table'")).map(row => row.name));
  const tables = parentsFirst([...columns.keys()], references).filter(table => there.has(table));

  // Emptied here, in the transaction that fills them: PostgreSQL then writes
  // the rows once, to the tables themselves, and not to its log as well.
  await tx.run(`TRUNCATE ${[...columns.keys()].map(quoted).join(', ')}`);
  // The history it adds to is copied too.
  await tx.run('ALTER TABLE bgp_updates DISABLE TRIGGER bgp_count_withdrawals');
  // Checking and filing each reading as it goes in takes longer than all of
  // them at the end, and many times longer where there is little memory.
  for (const index of Object.keys(MEASUREMENT_INDEXES)) await tx.run(`DROP INDEX IF EXISTS ${index}`);
  const rules = await tx.all<{ name: string; definition: string }>(
    `SELECT conname AS name, pg_get_constraintdef(oid) AS definition FROM pg_constraint
     WHERE conrelid = 'measurements'::regclass AND contype = 'f'`
  );
  for (const { name } of rules) await tx.run(`ALTER TABLE measurements DROP CONSTRAINT ${quoted(name)}`);

  // What can be pointed at, as it arrives.
  const arrived = new Map<string, Set<unknown>>();
  for (const { parent, parentColumn } of references) arrived.set(`${parent}.${parentColumn}`, new Set());

  const totals = new Map<string, number>();
  for (const table of tables) totals.set(table, (await allSql<{ total: number }>(sqlite, `SELECT COUNT(*) AS total FROM ${quoted(table)}`))[0].total);
  const large = Object.keys(NAMED).filter(table => totals.get(table));
  stepsPlanned([
    { id: 'import-rest', label: LABELS['import-rest'] },
    ...large.map(table => ({ id: `import-${table}`, label: `Moving ${NAMED[table]}` })),
    { id: 'import-indexes', label: LABELS['import-indexes'] },
    { id: 'import-statistics', label: LABELS['import-statistics'] },
  ]);

  let readings = 0;
  stepStarted('import-rest', LABELS['import-rest']);
  // The readings last: they are nearly all of it, and a fault in anything else is found before the wait.
  for (const table of [...tables.filter(each => !large.includes(each)), ...large]) {
    if (large.includes(table)) stepDone('import-rest');
    const count = await copyTable(sqlite, tx, table, totals.get(table)!, columns.get(table)!, references.filter(each => each.table === table), arrived);
    if (table === 'measurements') readings = count;
  }
  stepDone('import-rest');

  if (tables.includes('settings')) await moveLegacyAccounts(sqlite, tx);

  stepStarted('import-indexes', LABELS['import-indexes']);
  for (const { name, definition } of rules) await tx.run(`ALTER TABLE measurements ADD CONSTRAINT ${quoted(name)} ${definition}`);
  for (const [name, on] of Object.entries(MEASUREMENT_INDEXES)) await tx.run(`CREATE INDEX ${name} ON ${on}`);
  await tx.run('ALTER TABLE bgp_updates ENABLE TRIGGER bgp_count_withdrawals');
  // The next row of each numbered table comes after the last that was copied.
  for (const [table, its] of columns) {
    const id = its.find(column => column.name === 'id' && column.type === 'bigint');
    if (id) await tx.run(`SELECT setval(pg_get_serial_sequence('${quoted(table)}', 'id'), (SELECT COALESCE(MAX(id), 0) + 1 FROM ${quoted(table)}), false)`);
  }
  stepDone('import-indexes');

  await tx.run(
    'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value',
    [IMPORTED_KEY, JSON.stringify({ at: Date.now(), from: file, readings })]
  );
  return readings;
}

/** Copy one table, and check that what was read is what is there. Returns how many rows it has. */
async function copyTable(
  sqlite: sqlite3.Database,
  tx: Database,
  table: string,
  total: number,
  wanted: Column[],
  references: Reference[],
  arrived: Map<string, Set<unknown>>
): Promise<number> {
  const its = new Set((await allSql<{ name: string }>(sqlite, `PRAGMA table_info(${quoted(table)})`)).map(row => row.name));
  const columns = wanted.filter(column => its.has(column.name));
  if (columns.length === 0) return 0;
  const names = columns.map(column => quoted(column.name)).join(', ');
  // Batches are found by row number, except in the one table that has none.
  const [{ sql: definition }] = await allSql<{ sql: string }>(sqlite, "SELECT sql FROM sqlite_master WHERE type = 'table' AND name = ?", [table]);
  const numbered = !/WITHOUT\s+ROWID/i.test(definition);

  const insert =
    `INSERT INTO ${quoted(table)} (${names}) SELECT ${names} FROM json_to_recordset(?::json) ` +
    `AS r(${columns.map(column => `${quoted(column.name)} ${column.type}`).join(', ')})`;
  const kept = [...arrived].filter(([key]) => key.startsWith(`${table}.`)).map(([key, values]) => ({ column: key.slice(table.length + 1), values }));

  const step = NAMED[table] && total > 0 ? `import-${table}` : null;
  if (step) stepStarted(step, `Moving ${NAMED[table]}`, total);

  let read = 0;
  let stored = 0;
  let orphans = 0;
  let refused = 0;
  let sum = 0;
  const readAfter = (place: number) => allSql<Record<string, unknown>>(
    sqlite,
    numbered
      ? `SELECT rowid AS "~row", ${names} FROM ${quoted(table)} WHERE rowid > ? ORDER BY rowid LIMIT ${BATCH_ROWS}`
      : `SELECT ${names} FROM ${quoted(table)} LIMIT ${BATCH_ROWS} OFFSET ?`,
    [place]
  );
  let next = readAfter(0);
  for (;;) {
    const rows = await next;
    if (rows.length === 0) break;
    read += rows.length;
    // The next are read while these are stored.
    next = readAfter(numbered ? Number(rows[rows.length - 1]['~row']) : read);
    // Waited for at the top of the loop, unless storing these fails first.
    next.catch(() => {});

    const batch: Array<Record<string, unknown>> = [];
    for (const row of rows) {
      if (table === 'settings' && LEFT_BEHIND_SETTINGS.has(String(row.key))) continue;
      const out: Record<string, unknown> = {};
      for (const column of columns) out[column.name] = converted(row[column.name], column);
      // SQLite once let a row stay behind when what it belonged to was deleted.
      let orphan = false;
      for (const reference of references) {
        const value = out[reference.column];
        if (value === null || value === undefined || arrived.get(`${reference.parent}.${reference.parentColumn}`)!.has(value)) continue;
        if (reference.owned) orphan = true;
        else out[reference.column] = null;
      }
      if (orphan) orphans++;
      else batch.push(out);
    }

    const taken = await insertBatch(tx, insert, batch, table);
    refused += batch.length - taken.length;
    stored += taken.length;
    for (const row of taken) {
      for (const { column, values } of kept) values.add(row[column]);
      if (table === 'measurements') sum += fingerprint(row);
    }
    if (step) stepProgress(step, read);
  }

  if (refused > 10 && refused > read * REFUSED_AT_MOST) {
    throw new Error(`PostgreSQL did not take ${plural(refused, 'row')} of ${read.toLocaleString('en-US')} from ${table}, so nothing was moved. The SQLite database is as it was.`);
  }
  const check = await tx.get<{ count: number; sum: number }>(
    `SELECT COUNT(*) AS count, ${table === 'measurements' ? 'COALESCE(SUM(timestamp % 1000003 + success), 0)' : '0::bigint'} AS sum FROM ${quoted(table)}`
  );
  if (check!.count !== stored || check!.sum !== sum) {
    throw new Error(`Not every row of ${table} arrived in PostgreSQL (${check!.count} of ${stored}), so nothing was moved. The SQLite database is as it was.`);
  }

  if (orphans > 0) console.log(`Database: left out ${plural(orphans, 'row')} of ${table} that belonged to something deleted`);
  if (refused > 0) console.warn(`Database: left out ${plural(refused, 'damaged row')} of ${table}`);
  if (step) stepDone(step, stored.toLocaleString('en-US'));
  return stored;
}

const fingerprint = (row: Record<string, unknown>) => (Number(row.timestamp) % 1000003) + Number(row.success);

/** Store some rows. In a history, one that is refused is left out; the rows it was among are not. Returns those that went in. */
async function insertBatch(tx: Database, insert: string, batch: Array<Record<string, unknown>>, table: string): Promise<Array<Record<string, unknown>>> {
  if (batch.length === 0) return batch;
  if (!HISTORY.has(table)) {
    await tx.run(insert, [JSON.stringify(batch)]);
    return batch;
  }
  try {
    await tx.transaction(inner => inner.run(insert, [JSON.stringify(batch)]));
    return batch;
  } catch (error) {
    // Class 22 is a value it cannot hold, 23 one that breaks a rule. Anything else (a full disk) is not about the rows.
    if (!/^2[23]/.test((error as { code?: string }).code ?? '')) throw error;
    if (batch.length === 1) return [];
    const half = Math.ceil(batch.length / 2);
    return [...(await insertBatch(tx, insert, batch.slice(0, half), table)), ...(await insertBatch(tx, insert, batch.slice(half), table))];
  }
}
