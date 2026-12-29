import path from 'node:path';
import { Client, type Pool } from 'pg';
import { databaseOn, openPool, whileLocked, type Connection, type Database } from './connection';
import { builtInPostgres } from './postgres-server';
import { ownPostgres, usesBuiltInPostgres } from './postgres-settings';
import { runMigrations } from './schema';
import { importSqlite, sqliteWaiting } from './sqlite/import';
import { sqlitePath } from './sqlite/path';
import { DatabaseProblem, databaseFailed, databaseOpeningAgain, databaseReady, stepForgotten, stepStarted, upgradeProgress, type UpgradeRecord } from './upgrade-progress';

/**
 * Opening the database: finding or starting PostgreSQL, bringing its tables up
 * to date, and bringing over what an older version kept in SQLite.
 */

interface Open {
  pool: Pool;
  database: Database;
}

/**
 * The one pool of connections, and its opening, for the whole process. Held on
 * globalThis because Next.js bundles route handlers into separate module
 * graphs: a module-local one would mean each of them opening its own, and
 * running every startup step in parallel with the rest.
 */
const STORE_KEY = Symbol.for('clearping.database');
type Store = { open: Open | null; opening: Promise<Open> | null };
const store: Store = ((globalThis as typeof globalThis & { [STORE_KEY]?: Store })[STORE_KEY] ??= { open: null, opening: null });

/** Any number, as long as it is always this one: what a process holds while it changes the tables. */
const UPGRADE_LOCK = 1_129_066_567;

/** The oldest PostgreSQL still looked after by its makers. */
const OLDEST_MAJOR = 14;

/** Where the built-in PostgreSQL keeps its files: a folder beside the SQLite database it took over from. */
export function postgresFolder(): string {
  return path.join(/* turbopackIgnore: true */ path.dirname(sqlitePath()), 'postgres');
}

/** What to do about a server that would not have us, in words. Never with the password in it. */
function explained(error: unknown, server: Connection): Error {
  const { code, message } = error as { code?: string; message: string };
  const where = `${server.host}:${server.port}`;
  const why = {
    ENOTFOUND: `there is no "${server.host}". Check CLEARPING_POSTGRES_HOST.`,
    EAI_AGAIN: `there is no "${server.host}". Check CLEARPING_POSTGRES_HOST.`,
    ECONNREFUSED: 'nothing answers there. Check that the server is running, and CLEARPING_POSTGRES_HOST and CLEARPING_POSTGRES_PORT.',
    // A folder given as the host is where the server's socket is.
    ENOENT: 'nothing answers there. Check that the server is running, and CLEARPING_POSTGRES_HOST and CLEARPING_POSTGRES_PORT.',
    '28P01': `the password for "${server.user}" was refused. Check CLEARPING_POSTGRES_USER and CLEARPING_POSTGRES_PASSWORD.`,
    '28000': `"${server.user}" is not let in from here. Check CLEARPING_POSTGRES_USER, CLEARPING_POSTGRES_SSL and the server's pg_hba.conf. It said: ${message}`,
    '3D000': `it has no database called "${server.database}", and "${server.user}" may not make one. Make it there with "${server.user}" as its owner, or set CLEARPING_POSTGRES_DATABASE.`,
    '42501': `"${server.user}" may not make tables in the database "${server.database}". Make "${server.user}" the owner of it. It said: ${message}`,
  }[code ?? ''];
  return new DatabaseProblem(
    `Cannot use the PostgreSQL server at ${where}: ${why ?? message}`,
    'The PostgreSQL server ClearPing is set to use cannot be reached, or did not let it in.',
    { cause: error }
  );
}

/** A server that is only just starting: worth waiting for, as one in the same Compose file is. */
const NOT_YET = new Set(['ECONNREFUSED', 'ENOENT', 'ENOTFOUND', 'EAI_AGAIN', 'ETIMEDOUT', 'ECONNRESET', '57P03']);
const PATIENCE_MS = 60_000;
const WAITING = 'waiting-for-server';

/** Reach the server, making the database on it if there is none by that name. */
async function reach(server: Connection, patience: number): Promise<void> {
  const until = Date.now() + patience;
  for (;;) {
    const client = new Client({ ...server, connectionTimeoutMillis: 10_000 });
    client.on('error', () => {});
    try {
      await client.connect();
      const { rows } = await client.query<{ major: number }>("SELECT current_setting('server_version_num')::int / 10000 AS major");
      if (rows[0].major < OLDEST_MAJOR) {
        throw new Error(`The PostgreSQL server at ${server.host}:${server.port} is version ${rows[0].major}. ClearPing needs ${OLDEST_MAJOR} or newer.`);
      }
      return;
    } catch (error) {
      const code = (error as { code?: string }).code ?? '';
      if (code === '3D000') return await makeDatabase(server, error);
      if (!NOT_YET.has(code) || Date.now() >= until) throw code ? explained(error, server) : error;
      if (!upgradeProgress().steps.some(step => step.id === WAITING)) {
        console.log(`Database: waiting up to ${patience / 1000}s for the PostgreSQL server at ${server.host}:${server.port} (${code})`);
        stepStarted(WAITING, 'Waiting for the PostgreSQL server to answer');
      }
    } finally {
      await client.end().catch(() => {});
    }
    await new Promise(resolve => setTimeout(resolve, 1000));
  }
}

async function makeDatabase(server: Connection, missing: unknown): Promise<void> {
  const client = new Client({ ...server, database: 'postgres', connectionTimeoutMillis: 10_000 });
  client.on('error', () => {});
  try {
    await client.connect();
    await client.query(`CREATE DATABASE ${client.escapeIdentifier(server.database!)} ENCODING 'UTF8' TEMPLATE template0`);
    console.log(`Database: made the database "${server.database}"`);
  } catch (error) {
    // Made at the same moment by a separate prober.
    if (!['42P04', '23505'].includes((error as { code?: string }).code ?? '')) throw explained(missing, server);
  } finally {
    await client.end().catch(() => {});
  }
}

async function openPostgres(): Promise<Open> {
  const builtIn = usesBuiltInPostgres();
  const server = builtIn ? { ...(await builtInPostgres(postgresFolder())), database: 'clearping' } : ownPostgres();
  await reach(server, builtIn ? 0 : PATIENCE_MS).finally(() => stepForgotten(WAITING));

  const pool = openPool(server);
  const database = databaseOn(pool);
  try {
    await whileLocked(pool, UPGRADE_LOCK, async () => {
      await runMigrations(database).catch(error => {
        throw (error as { code?: string }).code === '42501' ? explained(error, server) : error;
      });
      // Not imported above: sign-in needs the database, and is only wanted for its tables here.
      const { makeAuthTables } = await import('../security/auth');
      await makeAuthTables({ pool, database });
      const old = sqlitePath();
      if (await sqliteWaiting(database, old)) await importSqlite(database, old, builtIn ? postgresFolder() : undefined);
      await recordUpgrade(database).catch(error => console.warn('Database: could not keep a record of the upgrade:', error));
    });
    return { pool, database };
  } catch (error) {
    await pool.end().catch(() => {});
    throw error;
  }
}

/** Open the database, once: everyone who asks while it is being opened waits for the same one. */
async function opened(): Promise<Open> {
  if (store.open) return store.open;
  if (store.opening) return store.opening;

  databaseOpeningAgain();
  const opening = openPostgres();
  store.opening = opening;
  opening.then(
    open => {
      // Closed again while it was being opened: nobody is left to use it.
      if (store.opening !== opening) return void open.pool.end().catch(() => {});
      store.open = open;
      store.opening = null;
      databaseReady();
    },
    // A failed open must not stick, or the next attempt in this process
    // repeats it after whatever was wrong has been put right.
    error => {
      console.error('Database: could not be opened:', error);
      databaseFailed(error);
      if (store.opening === opening) store.opening = null;
    }
  );
  return opening;
}

/** Get the database ready to use. */
export async function initDatabase(): Promise<Database> {
  return (await opened()).database;
}

/** The database, opened if it is not. */
export async function getDatabase(): Promise<Database> {
  return (await opened()).database;
}

/** The connections themselves, for Better Auth, which asks its own queries. */
export async function getDatabaseAndPool(): Promise<Open> {
  return opened();
}

/**
 * Let go of every connection. The server itself keeps running: whoever ends
 * the process stops that (stopBuiltInPostgres).
 */
export async function closeDatabase(): Promise<void> {
  const { open } = store;
  store.open = null;
  store.opening = null;
  await open?.pool.end();
}

/** The last few upgrades, for Settings, Maintenance: when, from which version to which, and what was done. */
const UPGRADE_HISTORY_KEY = 'upgrade.history';
const UPGRADE_HISTORY_KEPT = 20;

async function readUpgradeHistory(database: Database): Promise<UpgradeRecord[]> {
  const row = await database.get<{ value: string }>('SELECT value FROM settings WHERE key = ?', [UPGRADE_HISTORY_KEY]);
  try {
    return row ? (JSON.parse(row.value) as UpgradeRecord[]) : [];
  } catch {
    return [];
  }
}

async function recordUpgrade(database: Database): Promise<void> {
  const progress = upgradeProgress();
  if (progress.steps.length === 0) return;
  const history = await readUpgradeHistory(database);
  history.unshift({
    at: Date.now(),
    from: progress.from,
    to: progress.to,
    tookMs: Date.now() - progress.startedAt,
    steps: progress.steps.map(step => ({ label: step.label, ...(step.detail ? { detail: step.detail } : {}) })),
  });
  await database.run(
    'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value',
    [UPGRADE_HISTORY_KEY, JSON.stringify(history.slice(0, UPGRADE_HISTORY_KEPT))]
  );
}

/** The upgrades this database has had, newest first. */
export async function getUpgradeHistory(): Promise<UpgradeRecord[]> {
  return readUpgradeHistory(await getDatabase());
}
