import { randomUUID } from 'node:crypto';
import { inject } from 'vitest';

/**
 * Points each test file at a database of its own, as somebody's own server is
 * pointed at. It is made when the file first opens it.
 */
const server = inject('postgres');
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
