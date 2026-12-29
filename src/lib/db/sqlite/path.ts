import path from 'node:path';

/**
 * Where the SQLite database is, or was. PostgreSQL's files go in a folder
 * beside it, so an install that says where one is has said where the other goes.
 */
export function sqlitePath(): string {
  return process.env.CLEARPING_DB_PATH
    ? path.resolve(process.env.CLEARPING_DB_PATH)
    // The comment keeps the bundler from reading this as a file the build
    // depends on. Without it a standalone build copies ./data/clearping.db,
    // the live database, into its output.
    : path.join(/* turbopackIgnore: true */ process.cwd(), 'data', 'clearping.db');
}
