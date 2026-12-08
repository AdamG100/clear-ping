/**
 * How fast the public ping address may be asked, so that guessing at it, or a
 * job stuck in a loop, costs ClearPing nothing.
 *
 * A window of the last minute for each key. Held in memory, bounded, and
 * pure apart from that: `now` is given.
 */

const WINDOW_MS = 60_000;
const MAX_KEYS = 10_000;

/** Pings one token may make in a minute. A job that runs every few seconds is within it. */
export const PINGS_PER_MINUTE = 60;
/** Requests with a token that is not any monitor's, from one address, in a minute. */
export const UNKNOWN_PER_MINUTE = 30;

export class Limiter {
  private readonly seen = new Map<string, number[]>();

  /** Count a request, and say whether it is within `max` a minute. A refused request is not counted again. */
  allow(key: string, max: number, now: number = Date.now()): boolean {
    const recent = (this.seen.get(key) ?? []).filter(at => now - at < WINDOW_MS);
    const allowed = recent.length < max;
    if (allowed) recent.push(now);
    // Moved to the end, so what is being asked now is the last to be forgotten.
    this.seen.delete(key);
    this.seen.set(key, recent);
    for (const old of this.seen.keys()) {
      if (this.seen.size <= MAX_KEYS) break;
      this.seen.delete(old);
    }
    return allowed;
  }
}
