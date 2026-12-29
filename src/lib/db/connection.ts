import { Pool, types, type PoolClient, type PoolConfig } from 'pg';

/**
 * Talking to PostgreSQL.
 *
 * Every query in ClearPing goes through a `Database`: `all`, `get` and `run`
 * with `?` for each value, and `transaction` for changes that belong
 * together. A transaction hands its work a `Database` of its own, and only
 * what is asked through that one is part of it.
 */
export interface Database {
  /** Every row a query returns. */
  all<T>(sql: string, params?: readonly unknown[]): Promise<T[]>;
  /** The first row a query returns, if it returns any. */
  get<T>(sql: string, params?: readonly unknown[]): Promise<T | undefined>;
  /** Make a change. Returns how many rows it touched. */
  run(sql: string, params?: readonly unknown[]): Promise<number>;
  /**
   * Make several changes that all happen or none do. The work may be started
   * again from the top if another transaction got in its way, so it must do
   * nothing outside the database that cannot be done twice.
   */
  transaction<T>(work: (database: Database) => Promise<T>): Promise<T>;
}

/** COUNT, SUM and the times (milliseconds) are 64-bit: within what a number holds exactly, so given as one. */
const INT8 = 20;
const NUMERIC = 1700;

const typeParsers: PoolConfig['types'] = {
  getTypeParser: ((oid: number, format?: 'text' | 'binary') =>
    oid === INT8 || oid === NUMERIC ? Number : types.getTypeParser(oid, format as 'text')) as typeof types.getTypeParser,
};

const rewritten = new Map<string, string>();
const REWRITTEN_KEPT = 1000;

/** `?` for each value, as the queries are written, into the `$1`, `$2` PostgreSQL takes. One inside quotes or a comment is left alone. */
export function numberedParams(sql: string): string {
  const known = rewritten.get(sql);
  if (known !== undefined) return known;

  let count = 0;
  const text = sql.replace(/'(?:[^']|'')*'|"(?:[^"]|"")*"|--[^\n]*|\?/g, found => (found === '?' ? `$${++count}` : found));
  // Lists of ids make a new text for each length, so there is a limit to how many are remembered.
  if (rewritten.size >= REWRITTEN_KEPT) rewritten.clear();
  rewritten.set(sql, text);
  return text;
}

/**
 * A value as PostgreSQL will take it. Text cannot hold a zero byte, which a
 * reply from a game server or a web server can; a flag is kept as 1 or 0; and
 * what is not a number is nothing.
 */
export function storable(value: unknown): unknown {
  if (value === undefined) return null;
  if (typeof value === 'string') return value.includes('\0') ? value.replaceAll('\0', '') : value;
  if (typeof value === 'boolean') return value ? 1 : 0;
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  return value;
}

type Queryable = Pick<PoolClient, 'query'>;

async function query(on: Queryable, sql: string, params: readonly unknown[]) {
  return on.query(numberedParams(sql), params.map(storable));
}

/** Two transactions each waiting for the other: PostgreSQL stops one of them, which only has to be done again. */
const GOT_IN_THE_WAY = new Set(['40P01', '40001']);
const ATTEMPTS = 5;

async function again<T>(work: () => Promise<T>): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await work();
    } catch (error) {
      if (attempt >= ATTEMPTS || !GOT_IN_THE_WAY.has((error as { code?: string }).code ?? '')) throw error;
      await new Promise(resolve => setTimeout(resolve, 50 * attempt * Math.random()));
    }
  }
}

function within(client: PoolClient): Database {
  let savepoints = 0;
  const database: Database = {
    all: async <T>(sql: string, params: readonly unknown[] = []) => (await query(client, sql, params)).rows as T[],
    get: async <T>(sql: string, params: readonly unknown[] = []) => (await query(client, sql, params)).rows[0] as T | undefined,
    run: async (sql, params = []) => (await query(client, sql, params)).rowCount ?? 0,
    // One inside another is part of it, and can fail without taking it down.
    transaction: async work => {
      const name = `inner_${++savepoints}`;
      await client.query(`SAVEPOINT ${name}`);
      try {
        const result = await work(database);
        await client.query(`RELEASE SAVEPOINT ${name}`);
        return result;
      } catch (error) {
        await client.query(`ROLLBACK TO SAVEPOINT ${name}`);
        throw error;
      }
    },
  };
  return database;
}

/** Do some work on one connection, inside a transaction. */
async function inTransaction<T>(pool: Pool, work: (database: Database) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  let broken: Error | undefined;
  try {
    await client.query('BEGIN');
    const result = await work(within(client));
    await client.query('COMMIT');
    return result;
  } catch (error) {
    // A connection that cannot even roll back is not given to anyone else.
    await client.query('ROLLBACK').catch(failed => { broken = failed as Error; });
    throw error;
  } finally {
    client.release(broken);
  }
}

/** The database the pool is connected to. */
export function databaseOn(pool: Pool): Database {
  return {
    all: async <T>(sql: string, params: readonly unknown[] = []) => (await query(pool, sql, params)).rows as T[],
    get: async <T>(sql: string, params: readonly unknown[] = []) => (await query(pool, sql, params)).rows[0] as T | undefined,
    run: (sql, params = []) => again(async () => (await query(pool, sql, params)).rowCount ?? 0),
    transaction: work => again(() => inTransaction(pool, work)),
  };
}

export type Connection = Pick<PoolConfig, 'host' | 'port' | 'database' | 'user' | 'password' | 'ssl'>;

export function openPool(connection: Connection): Pool {
  const pool = new Pool({
    ...connection,
    types: typeParsers,
    application_name: 'clearping',
    max: 10,
    connectionTimeoutMillis: 15_000,
    keepAlive: true,
  });
  // A connection lost while nobody was using it (the server restarted, say).
  // The pool opens another when one is wanted; unheard, this would end the process.
  pool.on('error', error => console.warn(`Database: lost a connection: ${error.message}`));
  return pool;
}

/**
 * Hold a lock that only one process at a time can, for as long as the work
 * takes: the dashboard and a separate prober start together, and only one of
 * them may be changing the tables.
 */
export async function whileLocked<T>(pool: Pool, key: number, work: () => Promise<T>): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query('SELECT pg_advisory_lock($1)', [key]);
    return await work();
  } finally {
    // Letting the connection go lets go of the lock, whatever state it is in.
    client.release(true);
  }
}
