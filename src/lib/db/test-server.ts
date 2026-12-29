import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Client } from 'pg';
import type { TestProject } from 'vitest/node';
import { builtInPostgres, stopBuiltInPostgres } from './postgres-server';

/**
 * The PostgreSQL the tests run on: one for the whole run, made in a temporary
 * folder the way ClearPing makes its own, and thrown away with it. Every test
 * file has a database to itself on it (test-database.ts).
 */

declare module 'vitest' {
  interface ProvidedContext {
    postgres: { host: string; port: number; user: string; password: string } | null;
  }
}

export default async function setup(project: TestProject) {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'clearping-tests-'));
  try {
    const { host, port, user, password } = await builtInPostgres(path.join(folder, 'postgres'));
    // Nobody misses these databases after a power cut, and a disk that is made
    // to write each of dozens of them out is most of what the run waits for.
    const client = new Client({ host, port, user, password, database: 'postgres' });
    await client.connect();
    await client.query('ALTER SYSTEM SET fsync = off');
    await client.query('SELECT pg_reload_conf()');
    await client.end();
    project.provide('postgres', { host: host!, port: port!, user: user!, password: password as string });
  } catch (error) {
    // Most tests need no database, and can still run.
    console.warn(`Tests that use the database will fail: ${(error as Error).message}`);
    project.provide('postgres', null);
  }
  return async () => {
    await stopBuiltInPostgres();
    fs.rmSync(folder, { recursive: true, force: true, maxRetries: 5 });
  };
}
