import type { ProbeResult } from '@/types/probe';
import { LOCAL_PROBE } from '@/types/probe-agent';
import { sameSecret } from '../security/secrets';
import { getScheduler } from '../scheduler';
import { Limiter, PINGS_PER_MINUTE, UNKNOWN_PER_MINUTE } from './limits';
import { findHeartbeatByToken, HEARTBEAT_TOKEN_PREFIX, noteHeartbeat } from './store';

/**
 * A cron job calling its monitor's URL.
 *
 * The one address ClearPing answers without a session, and so the one place
 * that must say nothing it does not have to: the token in the URL is all the
 * authority a request has, and a request with a wrong one is told only that
 * there is nothing there, the same whether the token has the look of one or
 * not, so it cannot be used to learn which exist. The token is a secret like a
 * probe agent's pairing token. It is not a sign-in, and has nothing to do
 * with Better Auth.
 */

export type HeartbeatEvent = 'ping' | 'start' | 'fail';

export const HEARTBEAT_EVENTS: readonly string[] = ['start', 'fail'];

/** What a token looks like: the prefix and 43 characters. A shorter or longer string is no one's. */
const TOKEN_SHAPE = /^hb_[A-Za-z0-9_-]{43}$/;

export function looksLikeToken(value: string): boolean {
  return value.startsWith(HEARTBEAT_TOKEN_PREFIX) && TOKEN_SHAPE.test(value);
}

export interface PingAnswer {
  status: 200 | 404 | 429;
  body: string;
  retryAfter?: number;
}

const NOT_FOUND: PingAnswer = { status: 404, body: 'Not found' };
const pingLimiter = new Limiter();
const unknownLimiter = new Limiter();

/**
 * Take a ping, the start of a run or a failure. Whatever the token, the work
 * done for a wrong one is a hash and a lookup, and it is counted against its
 * address (where that can be trusted) so a guess cannot be repeated freely.
 */
export async function receivePing(presented: string, event: HeartbeatEvent, address: string, now: number = Date.now()): Promise<PingAnswer> {
  const refuse = (): PingAnswer =>
    // One bucket for every address that cannot be told apart, so a guess is limited without anyone being kept out.
    unknownLimiter.allow(`unknown:${address}`, UNKNOWN_PER_MINUTE, now) ? NOT_FOUND : { status: 429, body: 'Too many requests', retryAfter: 60 };

  if (!looksLikeToken(presented)) return refuse();
  const found = await findHeartbeatByToken(presented);
  // The lookup was by hash; this is the comparison, in the same time whatever it finds.
  if (!found || found.probeType !== 'heartbeat' || !sameSecret(presented, found.token)) return refuse();

  if (!pingLimiter.allow(found.targetId, PINGS_PER_MINUTE, now)) return { status: 429, body: 'Too many requests', retryAfter: 60 };

  if (event === 'start') {
    await noteHeartbeat(found.targetId, { startAt: now });
    return { status: 200, body: 'OK' };
  }

  const runMs = found.lastStartAt !== null && now >= found.lastStartAt ? now - found.lastStartAt : undefined;
  await noteHeartbeat(found.targetId, { pingAt: now, startAt: null });

  // A paused monitor is told it was heard, and keeps no reading.
  if (found.active) {
    const failed = event === 'fail';
    const result: ProbeResult = {
      targetId: found.targetId,
      timestamp: new Date(now),
      latency: null,
      packetLoss: failed ? 100 : 0,
      jitter: null,
      success: !failed,
      ...(failed ? { errorMessage: 'The job reported that it failed' } : {}),
      details: { heartbeat: { event, ...(runMs !== undefined ? { runMs } : {}) } },
      probe: LOCAL_PROBE,
    };
    await getScheduler().recordHeartbeat(found.targetId, result);
  }
  return { status: 200, body: 'OK' };
}
