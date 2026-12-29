/**
 * Next.js startup hook.
 *
 * The scheduler used to be started lazily by whichever API route happened to
 * be hit first, which meant no probing happened until somebody opened the
 * page — close the tab, restart the server, and monitoring was silently dead
 * until the next visit. This runs once when the server boots instead.
 *
 * Set CLEARPING_EXTERNAL_PROBER=1 when running `npm run probe` as its own
 * process, so the two do not both probe the same targets.
 */
export async function register() {
  // Only the Node.js runtime can spawn `ping` or talk to the database.
  if (process.env.NEXT_RUNTIME !== 'nodejs') return;

  // A TZ that names no zone leaves Node on UTC without a word, and the page
  // on each viewer's own clock: said here, once, rather than found out from a
  // chart an hour or two off.
  const { configuredTimeZone } = await import('./lib/time-zone');
  if (process.env.TZ?.trim() && !configuredTimeZone(process.env.TZ)) {
    console.warn(`[Init] TZ="${process.env.TZ}" is not a time zone this machine knows; use an IANA name such as Europe/London`);
  }

  // Set in the Docker image: Next.js then leaves stopping to this. Without it
  // (npm start) Next.js ends the process, and PostgreSQL is told as it goes.
  if (process.env.NEXT_MANUAL_SIG_HANDLE) {
    const { stopInOrder } = await import('./lib/shutdown');
    stopInOrder('Init');
  }

  if (process.env.CLEARPING_EXTERNAL_PROBER === '1') {
    console.log('[Init] External prober configured; in-process scheduler disabled');
    const { initDatabase } = await import('./lib/db/open');
    void initDatabase().catch(error => console.error('[Init] Could not open the database:', error));
    return;
  }

  // Not waited for: Next.js answers nothing until this returns, and bringing
  // an older database up to date can take minutes. Until it is done the
  // proxy shows a page that says what it is doing (/upgrading).
  const { initializeServer } = await import('./lib/init');
  void initializeServer().catch(error => console.error('[Init] Could not start:', error));
}
