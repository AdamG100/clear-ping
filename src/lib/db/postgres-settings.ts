import fs from 'node:fs';
import type { Connection } from './connection';

/**
 * Which PostgreSQL ClearPing keeps its data in.
 *
 * Its own by default, which it starts and stops itself (postgres-server.ts)
 * and needs no settings. With CLEARPING_BUILTIN_POSTGRES=false, a server
 * somebody else runs, which the CLEARPING_POSTGRES_* settings say how to reach.
 */

const OFF = /^(false|off|no|0)$/i;
const ON = /^(true|on|yes|1)$/i;

type Env = Record<string, string | undefined>;

export function usesBuiltInPostgres(env: Env = process.env): boolean {
  const given = env.CLEARPING_BUILTIN_POSTGRES?.trim() ?? '';
  if (given && !OFF.test(given) && !ON.test(given)) {
    throw new Error(`CLEARPING_BUILTIN_POSTGRES is "${given}". Set it to false to use your own PostgreSQL server, or leave it out to use the one ClearPing comes with.`);
  }
  if (OFF.test(given)) return false;
  // Someone who has filled in a server means it to be used. Starting on the
  // built-in one instead would look like every monitor had gone.
  if (env.CLEARPING_POSTGRES_HOST?.trim()) {
    throw new Error('CLEARPING_POSTGRES_HOST is set, but ClearPing is still set to use the PostgreSQL it comes with. Set CLEARPING_BUILTIN_POSTGRES=false to use your own server, or remove CLEARPING_POSTGRES_HOST.');
  }
  return true;
}

/** Whether the connection is encrypted. Never without checking who answers: anyone in between could, and be given the password. */
function sslFrom(env: Env): Connection['ssl'] {
  const given = env.CLEARPING_POSTGRES_SSL?.trim().toLowerCase() || 'off';
  if (OFF.test(given)) return false;
  if (given === 'verify') {
    const file = env.CLEARPING_POSTGRES_SSL_CA?.trim();
    if (!file) return { rejectUnauthorized: true };
    try {
      return { rejectUnauthorized: true, ca: fs.readFileSync(/* turbopackIgnore: true */ file, 'utf8') };
    } catch (error) {
      throw new Error(`CLEARPING_POSTGRES_SSL_CA names a file that cannot be read: ${(error as Error).message}`, { cause: error });
    }
  }
  throw new Error(`CLEARPING_POSTGRES_SSL is "${given}". It can be off, or verify: encrypted, and the server's certificate is checked. For a certificate the server made itself, give it as CLEARPING_POSTGRES_SSL_CA.`);
}

/** How to reach somebody's own server. Throws, naming every setting that is missing or wrong. */
export function ownPostgres(env: Env = process.env): Connection {
  const missing = [
    ...(env.CLEARPING_POSTGRES_HOST?.trim() ? [] : ['CLEARPING_POSTGRES_HOST']),
    // Given as nothing is a server that asks for none; not given at all is forgotten.
    ...(env.CLEARPING_POSTGRES_PASSWORD === undefined ? ['CLEARPING_POSTGRES_PASSWORD'] : []),
  ];
  if (missing.length > 0) {
    throw new Error(`CLEARPING_BUILTIN_POSTGRES is false, so ClearPing needs to know which PostgreSQL server to use. Set ${missing.join(' and ')}.`);
  }
  const port = Number(env.CLEARPING_POSTGRES_PORT?.trim() || 5432);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error(`CLEARPING_POSTGRES_PORT is "${env.CLEARPING_POSTGRES_PORT}", which is not a port.`);
  }
  return {
    host: env.CLEARPING_POSTGRES_HOST!.trim(),
    port,
    database: env.CLEARPING_POSTGRES_DATABASE?.trim() || 'clearping',
    user: env.CLEARPING_POSTGRES_USER?.trim() || 'clearping',
    password: env.CLEARPING_POSTGRES_PASSWORD,
    ssl: sslFrom(env),
  };
}
