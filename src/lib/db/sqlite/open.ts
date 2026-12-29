import path from 'path';
import fs from 'fs';
import sqlite3 from 'sqlite3';
import type { IpVersion } from '@/types/probe';
import { addressFamilyFor } from '@/lib/probes/host';
import { runMigrations } from './migrations';
import { finishProbeUpgrade, reconcileTargetProbes } from './probe-tags';

/**
 * The SQLite database ClearPing kept everything in before PostgreSQL.
 *
 * All that is done with one now is to open it, bring it up to the newest shape
 * it had, whatever its age, and copy what is in it (import.ts). Nothing here is
 * used once that is done, and nothing here is added to: a change to the
 * tables goes in ../schema.ts.
 */

type Database = sqlite3.Database;

interface TargetRow {
  id: string;
  host: string;
  ip_version: IpVersion | null;
  resolved_address: string | null;
}

export function runSql(database: Database, sql: string, params: unknown[] = []): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    database.run(sql, params, function (err) {
      if (err) reject(err);
      else resolve();
    });
  });
}

export function allSql<T>(database: Database, sql: string, params: unknown[] = []): Promise<T[]> {
  return new Promise<T[]>((resolve, reject) => {
    database.all(sql, params, (err, rows) => (err ? reject(err) : resolve((rows ?? []) as T[])));
  });
}

/** The CREATE TABLE statement a table was made with, or null if it does not exist. */
async function tableDefinition(database: Database, table: string): Promise<string | null> {
  return new Promise((resolve, reject) => {
    database.get(
      `SELECT sql FROM sqlite_master WHERE type = 'table' AND name = ?`,
      [table],
      (err, row) => {
        if (err) reject(err);
        else resolve((row as { sql: string } | undefined)?.sql ?? null);
      }
    );
  });
}

/**
 * Replace a table's definition while keeping its rows.
 *
 * SQLite cannot alter a CHECK constraint, so loosening one means building the
 * table again under a temporary name, copying the rows across and swapping it
 * in. Foreign keys are switched off for the duration, which is what stops
 * dropping the old table from cascading into every row that references it: with
 * them on, rebuilding `targets` would delete the entire measurement history.
 * The switch cannot be flipped inside a transaction, so it brackets one.
 */
async function rebuildTable(
  database: Database,
  table: string,
  createSql: (name: string) => string,
  columns: string[]
): Promise<void> {
  const replacement = `${table}_rebuild`;
  const list = columns.join(', ');

  await runSql(database, 'PRAGMA foreign_keys = OFF');
  try {
    await runSql(database, 'BEGIN IMMEDIATE');
    try {
      // Left behind only if a previous attempt was killed part-way.
      await runSql(database, `DROP TABLE IF EXISTS ${replacement}`);
      await runSql(database, createSql(replacement));
      await runSql(database, `INSERT INTO ${replacement} (${list}) SELECT ${list} FROM ${table}`);
      await runSql(database, `DROP TABLE ${table}`);
      await runSql(database, `ALTER TABLE ${replacement} RENAME TO ${table}`);
      await runSql(database, 'COMMIT');
    } catch (error) {
      await runSql(database, 'ROLLBACK').catch(() => {});
      throw error;
    }
  } finally {
    await runSql(database, 'PRAGMA foreign_keys = ON');
  }
}

/**
 * File measurements that have no recorded family under the family their
 * target is probed over.
 *
 * Every reading taken before the family was recorded is one of these. Left
 * unfiled, a target's whole history would drop off its chart the day it was
 * switched to both families, because each family's line is drawn from the
 * readings filed under it. An address is its own family and a pinned name
 * says its own; a name left to the resolver is filed under the family it
 * last resolved to, which is the one it will have been measured over unless
 * the resolver's preference changed part-way through its history.
 */
async function backfillMeasurementFamilies(database: Database): Promise<void> {
  // Once only: readings are stored with their family now, and with no index
  // that holds `family` first, looking for the ones without it reads the
  // whole table at every start.
  const [done] = await allSql<{ value: string }>(database, 'SELECT value FROM settings WHERE key = ?', [FAMILIES_BACKFILLED]);
  if (done) return;

  const targets = await new Promise<Pick<TargetRow, 'id' | 'host' | 'ip_version' | 'resolved_address'>[]>(
    (resolve, reject) => {
      database.all(
        `SELECT id, host, ip_version, resolved_address FROM targets
         WHERE id IN (SELECT DISTINCT target_id FROM measurements WHERE family IS NULL)`,
        [],
        (err, rows) => (err ? reject(err) : resolve((rows ?? []) as TargetRow[]))
      );
    }
  );

  for (const target of targets) {
    const pinned = target.ip_version === 'ipv4' || target.ip_version === 'ipv6' ? target.ip_version : 'auto';
    const family =
      addressFamilyFor(target.host, pinned) ??
      (target.resolved_address ? addressFamilyFor(target.resolved_address) : null);
    if (!family) continue;

    await runSql(database, 'UPDATE measurements SET family = ? WHERE target_id = ? AND family IS NULL', [
      family,
      target.id,
    ]);
  }

  await runSql(database, 'INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)', [FAMILIES_BACKFILLED, 'true']);
}

/** Set once every reading that predates the family column has been filed under one. */
const FAMILIES_BACKFILLED = 'upgrade.families-backfilled';

const TARGET_COLUMNS = [
  'id', 'name', 'host', 'probe_type', 'interval', 'status', 'group_name', 'created_at',
  'updated_at', 'last_probe_at', 'sort_order', 'ip_version', 'resolved_address', 'probe_config',
];

/**
 * `probe_type` is deliberately unconstrained here. It used to carry
 * CHECK(probe_type IN ('ping', 'dns')), which made adding a probe a table
 * rebuild; the set of valid probes is enforced where targets are created and
 * edited instead.
 */
const targetsTableSql = (name: string) => `
  CREATE TABLE ${name} (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    host TEXT NOT NULL,
    probe_type TEXT NOT NULL,
    interval INTEGER NOT NULL,
    status TEXT NOT NULL CHECK(status IN ('active', 'paused', 'error')),
    group_name TEXT,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    last_probe_at INTEGER DEFAULT 0,
    sort_order INTEGER DEFAULT 0,
    ip_version TEXT NOT NULL DEFAULT 'auto',
    resolved_address TEXT,
    probe_config TEXT
  )`;

/**
 * A bind mount Docker created as root, while the image runs as uid 1000, is
 * the usual reason a new install cannot open its database. The process cannot
 * change that ownership itself, so the log gives the command that does.
 */
function databasePermissionMessage(dbPath: string): string {
  const uid = process.getuid?.();
  const who = uid === undefined ? '' : ` It runs as uid ${uid}.`;
  const fix = uid === undefined
    ? ''
    : ` For a Docker bind mount, on the host in the directory with the Compose file:\n\n  sudo chown -R ${uid}:${uid} ./data\n\nor use a named volume, as the docker run examples do.`;
  return `Cannot open the database at ${dbPath}: permission denied.${who}${fix}`;
}

/**
 * The database or a file beside it that this process may read but not write,
 * and who owns it: a database restored or copied in by root, say, while the
 * image runs as uid 1000. SQLite opens such a file and only refuses at the
 * first write, which for an upgrade is part-way into it.
 */
function unwritableFile(dbPath: string): { file: string; owner?: number; mode?: number; readOnlyMount: boolean } | null {
  for (const file of [path.dirname(dbPath), dbPath, `${dbPath}-wal`, `${dbPath}-shm`]) {
    if (!fs.existsSync(/* turbopackIgnore: true */ file)) continue;
    try {
      fs.accessSync(/* turbopackIgnore: true */ file, fs.constants.W_OK);
    } catch (error) {
      let owner: number | undefined;
      let mode: number | undefined;
      try {
        const stat = fs.statSync(/* turbopackIgnore: true */ file);
        owner = stat.uid;
        mode = stat.mode & 0o777;
      } catch {}
      return { file, owner, mode, readOnlyMount: (error as { code?: string }).code === 'EROFS' };
    }
  }
  return null;
}

/** Why the database cannot be written, and the command that fixes it. */
function databaseReadOnlyMessage(dbPath: string, found = unwritableFile(dbPath)): string {
  const uid = process.getuid?.();
  const then = '\n\nthen choose Try again, or restart ClearPing.';
  const onHost = (command: string) => ` On the host, in the directory with the Compose file:\n\n  ${command}${then}`;
  const mode = found?.mode !== undefined ? ` (mode ${found.mode.toString(8).padStart(3, '0')})` : '';

  // Each cause has its own fix: a chown cannot help a file its owner may not write.
  let why: string;
  let fix = '';
  if (!found || found.readOnlyMount) {
    why = 'the file system it is on is mounted read-only';
    fix = ' Check the volume is not mounted with :ro, and that the host can write to the folder (touch ./data/test).' + then.replace('\n\nthen', ' Then');
  } else if (uid !== undefined && found.owner !== undefined && found.owner !== uid) {
    why = `${found.file} belongs to uid ${found.owner} and ClearPing runs as uid ${uid}`;
    fix = onHost(`sudo chown -R ${uid}:${uid} ./data`);
  } else {
    why = `${found.file}${mode} has no permission to write, even for its owner`;
    fix = onHost('sudo chmod -R u+rwX ./data');
  }
  return `The database at ${dbPath} can be read but not changed: ${why}. Nothing was changed.${fix}`;
}

function isReadOnlyError(error: unknown): boolean {
  return (error as { code?: string }).code === 'SQLITE_READONLY';
}

function isDatabasePermissionError(error: unknown): boolean {
  const code = (error as { code?: string }).code;
  return code === 'EACCES' || code === 'EPERM' || code === 'SQLITE_CANTOPEN';
}

/**
 * Open `dbPath` and report failure through the callback. Without one, sqlite3
 * emits the error on the database object and it becomes an uncaught exception
 * before anything can explain it.
 */
function openSqlite(dbPath: string): Promise<Database> {
  const sqlite = sqlite3.verbose();
  return new Promise((resolve, reject) => {
    try {
      const handle = new sqlite.Database(dbPath, err => {
        if (!err) {
          resolve(handle);
          return;
        }
        // close() never calls back on a handle that failed to open.
        handle.close(() => {});
        reject(err);
      });
    } catch (error) {
      reject(error as Error);
    }
  });
}

/**
 * Open an SQLite database and bring it up to the last shape there was, so that
 * what copies it has one shape to know and not every one there has been.
 */
export async function openUpgradedSqlite(dbPath: string): Promise<Database> {
  let database: Database;
  try {
    database = await openSqlite(dbPath);
  } catch (error) {
    if (!isDatabasePermissionError(error)) throw error;
    const message = databasePermissionMessage(dbPath);
    console.error(`Database: ${message}`);
    throw new Error(message, { cause: error });
  }

  try {
    // Said before anything is tried, rather than as SQLITE_READONLY from
    // whichever change happens to write first.
    const unwritable = unwritableFile(dbPath);
    if (unwritable) throw new Error(databaseReadOnlyMessage(dbPath, unwritable));
    await bringUpToDate(database, dbPath);
    return database;
  } catch (error) {
    await closeSqlite(database).catch(() => {});
    // Read-only though every file looked writable: a read-only mount.
    if (isReadOnlyError(error)) throw new Error(databaseReadOnlyMessage(dbPath), { cause: error });
    throw error;
  }
}

export function closeSqlite(database: Database): Promise<void> {
  return new Promise((resolve, reject) => database.close(error => (error ? reject(error) : resolve())));
}

async function bringUpToDate(database: Database, dbPath: string): Promise<void> {
  // Foreign keys are off by default in SQLite, which silently disables the
  // ON DELETE CASCADE below — deleting a target would leave its measurements
  // behind forever.
  //
  // WAL lets the UI read while the prober writes instead of the two blocking
  // each other, and NORMAL synchronous avoids an fsync per probe. The worst
  // case for that trade is losing the last few measurements on an OS crash,
  // which for sampled monitoring data is an acceptable loss.
  for (const pragma of [
    'PRAGMA foreign_keys = ON',
    'PRAGMA journal_mode = WAL',
    'PRAGMA synchronous = NORMAL',
    'PRAGMA busy_timeout = 5000',
  ]) {
    await new Promise<void>((resolve, reject) => {
      database.run(pragma, function (err) {
        if (err) reject(err);
        else resolve();
      });
    });
  }

  // Create targets table
  await new Promise<void>((resolve, reject) => {
    database.run(targetsTableSql('targets').replace('CREATE TABLE', 'CREATE TABLE IF NOT EXISTS'), function(err) {
      if (err) {
        console.error('Database: Error creating targets table:', err);
        reject(err);
      } else {
        console.log('Database: Ensured targets table exists');
        resolve();
      }
    });
  });

  // Create measurements table
  await new Promise<void>((resolve, reject) => {
    database.run(`
      CREATE TABLE IF NOT EXISTS measurements (
        id TEXT PRIMARY KEY,
        target_id TEXT NOT NULL,
        timestamp INTEGER NOT NULL,
        latency REAL,
        latency_min REAL,
        latency_max REAL,
        latency_p10 REAL,
        latency_p25 REAL,
        latency_p50 REAL,
        latency_p75 REAL,
        latency_p90 REAL,
        packet_loss REAL DEFAULT 0,
        jitter REAL,
        success INTEGER NOT NULL,
        error_message TEXT,
        FOREIGN KEY (target_id) REFERENCES targets(id) ON DELETE CASCADE
      )
    `, function(err) {
      if (err) {
        console.error('Database: Error creating measurements table:', err);
        reject(err);
      } else {
        console.log('Database: Ensured measurements table exists');
        resolve();
      }
    });
  });

  // Columns added after the original schema. Existing databases are migrated
  // in place; rows written before a column existed keep NULL, and every read
  // path falls back rather than assuming the value is there.
  for (const column of [
    // What the probe learned beyond its timings, as JSON; see ProbeDetails.
    'details TEXT',
    // 4 or 6: the address family the probe ran over. A target probed over
    // both writes one row of each per round. NULL where it is not known,
    // which includes every row written before the column existed.
    'family INTEGER',
    'jitter REAL',
    'latency_min REAL',
    'latency_max REAL',
    'latency_p10 REAL',
    'latency_p25 REAL',
    'latency_p50 REAL',
    'latency_p75 REAL',
    'latency_p90 REAL',
  ]) {
    await new Promise<void>((resolve, reject) => {
      database.run(`ALTER TABLE measurements ADD COLUMN ${column}`, function (err) {
        if (err && !err.message.includes('duplicate column name')) {
          console.error(`Database: Error adding column ${column}:`, err);
          reject(err);
        } else {
          resolve();
        }
      });
    });
  }

  // Create indexes
  await new Promise<void>((resolve, reject) => {
    database.run(`CREATE INDEX IF NOT EXISTS idx_measurements_target_timestamp 
            ON measurements(target_id, timestamp DESC)`, function(err) {
      if (err) reject(err);
      else resolve();
    });
  });

  // What finds the newest reading of each probe, and each family of it,
  // without reading the history behind it is made once readings are tagged
  // with their probe (see probe-tags.ts), in place of the index on family alone.

  await new Promise<void>((resolve, reject) => {
    database.run(`CREATE INDEX IF NOT EXISTS idx_measurements_timestamp
            ON measurements(timestamp DESC)`, function(err) {
      if (err) reject(err);
      else resolve();
    });
  });

  // Add sort_order column to targets if missing
  await new Promise<void>((resolve, reject) => {
    database.run(`ALTER TABLE targets ADD COLUMN sort_order INTEGER DEFAULT 0`, function(err) {
      if (err && !err.message.includes('duplicate column name')) {
        console.error('Database: Error adding sort_order column:', err);
        reject(err);
      } else {
        resolve();
      }
    });
  });

  // Address-family choice for domain targets, and the address the last probe
  // of one resolved to. Targets that predate the columns read as 'auto',
  // which is how they were already being probed.
  for (const column of [
    `ip_version TEXT NOT NULL DEFAULT 'auto'`,
    'resolved_address TEXT',
    // Per-probe settings as JSON; see ProbeConfig.
    'probe_config TEXT',
  ]) {
    await new Promise<void>((resolve, reject) => {
      database.run(`ALTER TABLE targets ADD COLUMN ${column}`, function (err) {
        if (err && !err.message.includes('duplicate column name')) {
          console.error(`Database: Error adding column ${column}:`, err);
          reject(err);
        } else {
          resolve();
        }
      });
    });
  }

  // Databases created before TCP and HTTP probes existed only accept 'ping'
  // and 'dns' in probe_type. Every column the rebuild copies exists by now,
  // because the ALTERs above have already run.
  const targetsSql = await tableDefinition(database, 'targets');
  if (targetsSql && /CHECK\s*\(\s*probe_type/i.test(targetsSql)) {
    // A rebuild is transactional, but it is also the one migration here that
    // rewrites existing rows rather than adding to them, so take a snapshot
    // first. VACUUM INTO copies a consistent image, write-ahead log included.
    const backupPath = `${dbPath}.before-probe-types-${Date.now()}.bak`;
    try {
      await runSql(database, 'VACUUM INTO ?', [backupPath]);
      console.log(`Database: Backed up to ${backupPath} before migrating the targets table`);
    } catch (error) {
      console.warn('Database: Could not back up before migrating; continuing:', error);
    }

    await rebuildTable(database, 'targets', targetsTableSql, TARGET_COLUMNS);
    console.log('Database: Migrated targets table to accept new probe types');
  }

  // Create group_orders table
  await new Promise<void>((resolve, reject) => {
    database.run(`
      CREATE TABLE IF NOT EXISTS group_orders (
        group_name TEXT PRIMARY KEY,
        sort_order INTEGER NOT NULL DEFAULT 0
      )
    `, function(err) {
      if (err) {
        console.error('Database: Error creating group_orders table:', err);
        reject(err);
      } else {
        resolve();
      }
    });
  });

  // Everything above brings a database of any age up to the shape the
  // numbered migrations start from. Changes made since are in that list.
  await runMigrations(database);

  // After the migrations, which make the settings these keep their place in.
  await backfillMeasurementFamilies(database);
  await reconcileTargetProbes(database);
  await finishProbeUpgrade(database);
}
