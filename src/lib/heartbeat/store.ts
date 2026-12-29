import { newToken, tokenHash } from '../security/secrets';
import { getDatabase } from '../db/open';

/**
 * What is kept for each cron job monitor: the token its URL carries, and when
 * the job last reported in.
 *
 * The token is a secret like a probe agent's pairing token, not a sign-in: it
 * is the whole of what lets a job's request be accepted, so it is kept as it is
 * (the monitor's page has to show the URL) and never leaves except to those who
 * may change the monitor. It is looked up by its hash, so which tokens exist is
 * not something a request's timing can tell.
 */

export const HEARTBEAT_TOKEN_PREFIX = 'hb_';

interface Row {
  target_id: string;
  token: string;
  last_ping_at: number | null;
  last_start_at: number | null;
  last_miss_at: number | null;
}

export interface HeartbeatRecord {
  targetId: string;
  token: string;
  lastPingAt: number | null;
  lastStartAt: number | null;
  lastMissAt: number | null;
}

function recordOf(row: Row): HeartbeatRecord {
  return { targetId: row.target_id, token: row.token, lastPingAt: row.last_ping_at, lastStartAt: row.last_start_at, lastMissAt: row.last_miss_at };
}

async function run(sql: string, params: unknown[] = []): Promise<number> {
  return (await getDatabase()).run(sql, params);
}

async function all<T>(sql: string, params: unknown[] = []): Promise<T[]> {
  return (await getDatabase()).all<T>(sql, params);
}

/** Give a cron job monitor its token, if it has none yet. */
export async function ensureHeartbeat(targetId: string): Promise<void> {
  const token = newToken(HEARTBEAT_TOKEN_PREFIX);
  await run(
    'INSERT INTO heartbeats (target_id, token, token_hash, created_at) VALUES (?, ?, ?, ?) ON CONFLICT DO NOTHING',
    [targetId, token, tokenHash(token), Date.now()]
  );
}

/** A monitor's record, made if it has none: whoever may change it is shown its URL. */
export async function getHeartbeat(targetId: string): Promise<HeartbeatRecord> {
  await ensureHeartbeat(targetId);
  const [row] = await all<Row>('SELECT * FROM heartbeats WHERE target_id = ?', [targetId]);
  return recordOf(row);
}

/** A new token, and the old one stops working at once. */
export async function regenerateHeartbeatToken(targetId: string): Promise<string> {
  await ensureHeartbeat(targetId);
  const token = newToken(HEARTBEAT_TOKEN_PREFIX);
  await run('UPDATE heartbeats SET token = ?, token_hash = ? WHERE target_id = ?', [token, tokenHash(token), targetId]);
  return token;
}

/**
 * The monitor a token belongs to, with whether it is being watched. The
 * lookup is by the hash of what was presented; the caller then compares the
 * token itself in constant time.
 */
export async function findHeartbeatByToken(presented: string): Promise<(HeartbeatRecord & { active: boolean; probeType: string }) | null> {
  const [row] = await all<Row & { status: string; probe_type: string }>(
    `SELECT h.*, t.status, t.probe_type FROM heartbeats h JOIN targets t ON t.id = h.target_id WHERE h.token_hash = ?`,
    [tokenHash(presented)]
  );
  return row ? { ...recordOf(row), active: row.status === 'active', probeType: row.probe_type } : null;
}

/** The job reported in. `startedAt` is kept for the run's length until it finishes. */
export async function noteHeartbeat(targetId: string, change: { pingAt?: number; startAt?: number | null }): Promise<void> {
  const sets: string[] = [];
  const values: unknown[] = [];
  if (change.pingAt !== undefined) {
    sets.push('last_ping_at = ?');
    values.push(change.pingAt);
  }
  if (change.startAt !== undefined) {
    sets.push('last_start_at = ?');
    values.push(change.startAt);
  }
  if (sets.length === 0) return;
  await run(`UPDATE heartbeats SET ${sets.join(', ')} WHERE target_id = ?`, [...values, targetId]);
}

export async function noteMissedRun(targetId: string, at: number): Promise<void> {
  await run('UPDATE heartbeats SET last_miss_at = ? WHERE target_id = ?', [at, targetId]);
}

/** Every cron job's last ping and last miss, for the scheduler's look at what is overdue. */
export async function heartbeatStates(): Promise<Map<string, HeartbeatRecord>> {
  const rows = await all<Row>('SELECT * FROM heartbeats');
  return new Map(rows.map(row => [row.target_id, recordOf(row)]));
}
