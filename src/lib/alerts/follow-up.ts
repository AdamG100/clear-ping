import type { Alert, AlertEvent, AlertRule } from '@/types/probe';
import { getTargetById } from '../db/database';
import { displayTimeZone } from '@/lib/time-zone';
import { escalations, repeaters } from './actions';
import { inQuietHours } from './quiet';
import { deliverAlerts, getAlerts, recordFollowUp } from './store';

/**
 * Telling again about an alert that is still firing: repeating a notification
 * every so often, and escalating to other URLs when it has gone unanswered.
 *
 * One pass looks at every monitor that is firing, from the scheduler's clock
 * rather than a timer of its own for each. What was last sent is kept in the
 * database (when it fired or was last repeated, and how many escalations have
 * gone), so a restart neither forgets a repeat that is due nor sends one twice.
 */

/** How often the scheduler runs a pass. A repeat can be a minute late, no more. */
export const FOLLOW_UP_INTERVAL_MS = 30_000;

export interface DueFollowUp {
  kind: 'repeat' | 'escalation';
  urls: string[];
  /** For an escalation, how many have been sent once this one has. */
  escalationsSent?: number;
}

/**
 * What is due for one firing monitor of an alert at `now`: a repeat when one
 * has gone by since it was last told of, and the escalations whose wait is up.
 * Quiet hours hold a repeat back and let an escalation through only if the
 * alert says so; neither is marked sent, so what was held comes when they end.
 */
export function dueFollowUps(
  alert: Pick<Alert, 'actions' | 'notifyUrls' | 'traceOnFire' | 'traceCooldownMinutes' | 'traceKeepCount' | 'traceKeepDays' | 'quietHours'>,
  state: { lastFiredAt?: Date | null; lastNotifiedAt?: Date | null; escalationsSent?: number },
  now: number,
  zone?: string
): DueFollowUp[] {
  const firedAt = state.lastFiredAt?.getTime();
  if (firedAt === undefined) return [];
  const quiet = inQuietHours(alert.quietHours, now, zone);
  const due: DueFollowUp[] = [];

  if (!quiet) {
    const last = Math.max(state.lastNotifiedAt?.getTime() ?? 0, firedAt);
    const urls = [...new Set(repeaters(alert).filter(each => now - last >= each.everyMinutes * 60_000).flatMap(each => each.urls))];
    if (urls.length > 0) due.push({ kind: 'repeat', urls });
  }

  if (!quiet || alert.quietHours?.allowEscalation) {
    const sent = state.escalationsSent ?? 0;
    const waiting = escalations(alert);
    // One at a time, in order: a later one is not sent over an earlier that is not yet due.
    const next = waiting[sent];
    if (next && now - firedAt >= next.afterMinutes * 60_000) {
      // Several that are all due at once go together, so a restart after a long outage is one message.
      let count = sent;
      const urls: string[] = [];
      while (waiting[count] && now - firedAt >= waiting[count].afterMinutes * 60_000) {
        urls.push(...waiting[count].urls);
        count += 1;
      }
      due.push({ kind: 'escalation', urls: [...new Set(urls)], escalationsSent: count });
    }
  }
  return due;
}

let running = false;

/** One pass over every monitor that is firing. Never overlaps itself, and never throws. */
export async function runFollowUps(now = Date.now()): Promise<void> {
  if (running) return;
  running = true;
  try {
    const alerts = await getAlerts();
    for (const alert of alerts) {
      if (!alert.enabled) continue;
      for (const entry of alert.targets) {
        if (entry.state !== 'firing') continue;
        const due = dueFollowUps(alert, entry, now, displayTimeZone());
        if (due.length === 0) continue;
        const target = await getTargetById(entry.targetId);
        if (!target) continue;
        for (const each of due) {
          const rule: AlertRule = { ...alert, ...entry, state: 'firing' };
          const event: AlertEvent = {
            rule,
            followUp: each.kind,
            targetName: target.name,
            targetHost: target.host,
            targetGroup: target.group || undefined,
            transition: 'firing',
            metric: alert.metric,
            observed: null,
            threshold: alert.threshold,
            at: entry.lastFiredAt ?? new Date(now),
          };
          const result = await deliverAlerts([event], { urls: each.urls });
          if (!result.ok) console.error(`[Alerts] Could not send the ${each.kind} for ${target.name}: ${result.detail}`);
          // Marked even when it failed: a service that is down is not hammered every pass.
          await recordFollowUp(alert.id, entry.targetId, { at: now, ...(each.escalationsSent !== undefined ? { escalationsSent: each.escalationsSent } : {}) });
        }
      }
    }
  } catch (error) {
    console.error('[Alerts] Could not check for repeats and escalations:', error);
  } finally {
    running = false;
  }
}
