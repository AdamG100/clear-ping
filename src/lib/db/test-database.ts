import { randomUUID } from 'node:crypto';
import os from 'node:os';
import path from 'node:path';
import { inject } from 'vitest';

/**
 * Points each test file at a database of its own, as somebody's own server is
 * pointed at. It is made when the file first opens it.
 */
const server = inject('postgres');

// A folder that is not there, unless a file makes one of its own: left to
// itself it is ./data, and the tests would move a developer's own database.
process.env.CLEARPING_DB_PATH = path.join(os.tmpdir(), `clearping-no-database-${randomUUID()}`, 'clearping.db');
if (server) {
  Object.assign(process.env, {
    CLEARPING_BUILTIN_POSTGRES: 'false',
    CLEARPING_POSTGRES_HOST: server.host,
    CLEARPING_POSTGRES_PORT: String(server.port),
    CLEARPING_POSTGRES_USER: server.user,
    CLEARPING_POSTGRES_PASSWORD: server.password,
    CLEARPING_POSTGRES_DATABASE: `test_${randomUUID().replaceAll('-', '')}`,
  });
}
