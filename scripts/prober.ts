/**
 * Standalone probe runner.
 *
 * Runs the scheduler in its own process, writing to the same database the
 * Next.js app reads, so probe work does not share an event loop with request
 * handling. With a PostgreSQL server of your own, probing also continues while
 * the web app is not running. The built-in one is run by the web app: this
 * waits for it, and never starts or stops it.
 *
 *   npm run probe
 *
 * Start the web app with CLEARPING_EXTERNAL_PROBER=1 so it does not also
 * schedule probes.
 */

import { initDatabase, postgresFolder } from '../src/lib/db/open';
import { joinDashboardPostgres } from '../src/lib/db/postgres-server';
import { ownPostgres, usesBuiltInPostgres } from '../src/lib/db/postgres-settings';
import { getScheduler, startScheduler } from '../src/lib/scheduler';
import { stopInOrder } from '../src/lib/shutdown';

async function main() {
  console.log('[Prober] Starting standalone probe runner');
  if (usesBuiltInPostgres()) {
    console.log(`[Prober] Database: the dashboard's, in ${postgresFolder()}`);
    joinDashboardPostgres();
  } else {
    const { host, port, database } = ownPostgres();
    console.log(`[Prober] Database: ${database} on ${host}:${port}`);
  }
  stopInOrder('Prober');

  await initDatabase();
  await startScheduler();

  const status = getScheduler().getStatus();
  console.log(`[Prober] Scheduling ${status.targetCount} active target(s)`);

  // Surface failures loudly rather than leaving a half-dead prober running.
  process.on('unhandledRejection', reason => {
    console.error('[Prober] Unhandled rejection:', reason);
  });
}

main().catch(error => {
  console.error('[Prober] Failed to start:', error);
  process.exit(1);
});
