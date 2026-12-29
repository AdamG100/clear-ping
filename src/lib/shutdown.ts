import { closeDatabase } from './db/open';
import { stopBuiltInPostgres } from './db/postgres-server';
import { stopScheduler } from './scheduler';

/**
 * Stopping in order, when Docker or a service manager says to: no more
 * readings, then the database, then the server it runs on.
 *
 * Next.js otherwise ends the process by itself. In a container that takes the
 * built-in PostgreSQL with it, wherever it had got to: nothing is damaged, but
 * the last readings are lost and the next start has the log to go through.
 */

/** Docker gives a container ten seconds. */
const PATIENCE_MS = 2500;

export function stopInOrder(who: string): void {
  let stopping = false;
  const stop = async (signal: string) => {
    if (stopping) return;
    stopping = true;
    console.log(`[${who}] ${signal} received, stopping`);
    stopScheduler();
    // Whoever is still in the middle of something is cut off by the server stopping.
    await Promise.race([closeDatabase().catch(() => {}), new Promise(resolve => setTimeout(resolve, PATIENCE_MS))]);
    await stopBuiltInPostgres().catch(error => console.error(`[${who}] PostgreSQL did not stop in order:`, error));
    process.exit(0);
  };
  process.on('SIGTERM', () => void stop('SIGTERM'));
  process.on('SIGINT', () => void stop('SIGINT'));
}
