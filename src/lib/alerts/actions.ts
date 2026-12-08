import type { AlertAction } from '@/types/alert-rules';
import type { AlertSettings } from '@/types/probe';
import {
  MAX_TRACE_COOLDOWN_MINUTES,
  MAX_TRACE_KEEP_COUNT,
  MAX_TRACE_KEEP_DAYS,
  DEFAULT_TRACE_COOLDOWN_MINUTES,
  DEFAULT_TRACE_KEEP_COUNT,
  DEFAULT_TRACE_KEEP_DAYS,
} from '@/types/probe';
import { parseNotifyUrls } from './delivery';
import { MAX_TEMPLATE_BODY, MAX_TEMPLATE_TITLE } from './template';

/**
 * What an alert does when it fires, as a list of actions.
 *
 * An alert made before actions existed has none stored, and is read as the two
 * things it always did: notify its URLs, and trace the route if it is set to.
 * An alert with actions keeps the older fields (its URLs, whether it traces)
 * in step with them, so an older image reads what it can. Pure; no database.
 */

export const MAX_ACTIONS = 8;
export const MAX_ESCALATIONS = 4;
export const MAX_FOLLOW_UP_MINUTES = 7 * 24 * 60;

type ActionFields = Pick<AlertSettings, 'actions' | 'notifyUrls' | 'traceOnFire' | 'traceCooldownMinutes' | 'traceKeepCount' | 'traceKeepDays'>;

/** The actions an alert has: those it was given, or the ones its older fields stand for. */
export function actionsOf(alert: ActionFields): AlertAction[] {
  if (alert.actions) return alert.actions;
  const actions: AlertAction[] = [];
  if (alert.notifyUrls.length > 0) actions.push({ type: 'notify', urls: alert.notifyUrls });
  if (alert.traceOnFire) {
    actions.push({ type: 'trace', cooldownMinutes: alert.traceCooldownMinutes, keepCount: alert.traceKeepCount, keepDays: alert.traceKeepDays });
  }
  return actions;
}

/** Every URL an alert notifies, once each. */
export function notifyUrlsOf(actions: AlertAction[]): string[] {
  return [...new Set(actions.flatMap(action => (action.type === 'notify' ? action.urls : [])))];
}

/** The URLs a message about a transition goes to: all when it fires, those that want to hear of it when it clears. */
export function urlsForTransition(alert: ActionFields, transition: 'firing' | 'resolved'): string[] {
  const notify = actionsOf(alert).filter((action): action is Extract<AlertAction, { type: 'notify' }> => action.type === 'notify');
  return [...new Set(notify.filter(action => transition === 'firing' || action.onClear !== false).flatMap(action => action.urls))];
}

/** The notify actions that go on repeating while the alert fires. */
export function repeaters(alert: ActionFields): { urls: string[]; everyMinutes: number }[] {
  return actionsOf(alert).flatMap(action => (action.type === 'notify' && action.repeatMinutes ? [{ urls: action.urls, everyMinutes: action.repeatMinutes }] : []));
}

/** Escalations, soonest first. */
export function escalations(alert: ActionFields): Extract<AlertAction, { type: 'escalate' }>[] {
  return actionsOf(alert)
    .filter((action): action is Extract<AlertAction, { type: 'escalate' }> => action.type === 'escalate')
    .sort((a, b) => a.afterMinutes - b.afterMinutes);
}

/** The custom message, when the alert has one with something in it. */
export function customMessage(alert: ActionFields): { title?: string; body?: string } | null {
  const message = actionsOf(alert).find((action): action is Extract<AlertAction, { type: 'message' }> => action.type === 'message');
  return message && (message.title?.trim() || message.body?.trim()) ? { title: message.title?.trim() || undefined, body: message.body?.trim() || undefined } : null;
}

/** What the older fields should say for a list of actions. */
export function legacyFieldsOf(actions: AlertAction[]): Pick<AlertSettings, 'notifyUrls' | 'traceOnFire'> &
  Partial<Pick<AlertSettings, 'traceCooldownMinutes' | 'traceKeepCount' | 'traceKeepDays'>> {
  const trace = actions.find((action): action is Extract<AlertAction, { type: 'trace' }> => action.type === 'trace');
  return {
    notifyUrls: notifyUrlsOf(actions),
    traceOnFire: !!trace,
    ...(trace ? { traceCooldownMinutes: trace.cooldownMinutes, traceKeepCount: trace.keepCount, traceKeepDays: trace.keepDays } : {}),
  };
}

const wholeBetween = (value: unknown, low: number, high: number): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value >= low && value <= high;

/** Check the actions the API was sent; the tidied list, or what is wrong with it. */
export function parseActions(raw: unknown): { ok: true; actions: AlertAction[] } | { ok: false; error: string } {
  const fail = (error: string) => ({ ok: false as const, error });
  if (!Array.isArray(raw)) return fail('actions is a list');
  if (raw.length > MAX_ACTIONS) return fail(`An alert has at most ${MAX_ACTIONS} actions`);

  const actions: AlertAction[] = [];
  for (const entry of raw) {
    const each = entry as Record<string, unknown> | null;
    switch (each?.type) {
      case 'notify': {
        const urls = parseNotifyUrls(each.urls);
        if (!urls) return fail('A notify action takes Apprise URLs, such as discord://… or mailto://…');
        if (each.onClear !== undefined && typeof each.onClear !== 'boolean') return fail('onClear must be a boolean');
        if (each.repeatMinutes !== undefined && each.repeatMinutes !== null && !wholeBetween(each.repeatMinutes, 1, MAX_FOLLOW_UP_MINUTES)) {
          return fail(`repeatMinutes is a whole number of minutes from 1 to ${MAX_FOLLOW_UP_MINUTES}, or left out`);
        }
        actions.push({
          type: 'notify',
          urls,
          ...(each.onClear === false ? { onClear: false } : {}),
          ...(typeof each.repeatMinutes === 'number' ? { repeatMinutes: each.repeatMinutes } : {}),
        });
        break;
      }
      case 'escalate': {
        const urls = parseNotifyUrls(each.urls);
        if (!urls || urls.length === 0) return fail('An escalate action takes at least one Apprise URL to notify');
        if (!wholeBetween(each.afterMinutes, 1, MAX_FOLLOW_UP_MINUTES)) return fail(`afterMinutes is a whole number of minutes from 1 to ${MAX_FOLLOW_UP_MINUTES}`);
        actions.push({ type: 'escalate', afterMinutes: each.afterMinutes, urls });
        break;
      }
      case 'trace': {
        const cooldown = each.cooldownMinutes ?? DEFAULT_TRACE_COOLDOWN_MINUTES;
        const count = each.keepCount ?? DEFAULT_TRACE_KEEP_COUNT;
        const days = each.keepDays ?? DEFAULT_TRACE_KEEP_DAYS;
        if (!wholeBetween(cooldown, 1, MAX_TRACE_COOLDOWN_MINUTES)) return fail(`cooldownMinutes must be a whole number of minutes from 1 to ${MAX_TRACE_COOLDOWN_MINUTES}`);
        if (!wholeBetween(count, 1, MAX_TRACE_KEEP_COUNT)) return fail(`keepCount must be a whole number from 1 to ${MAX_TRACE_KEEP_COUNT}`);
        if (!wholeBetween(days, 1, MAX_TRACE_KEEP_DAYS)) return fail(`keepDays must be a whole number of days from 1 to ${MAX_TRACE_KEEP_DAYS}`);
        actions.push({ type: 'trace', cooldownMinutes: cooldown, keepCount: count, keepDays: days });
        break;
      }
      case 'message': {
        const title = each.title === undefined || each.title === null ? '' : each.title;
        const body = each.body === undefined || each.body === null ? '' : each.body;
        if (typeof title !== 'string' || title.length > MAX_TEMPLATE_TITLE) return fail(`A message title is text of up to ${MAX_TEMPLATE_TITLE} characters`);
        if (typeof body !== 'string' || body.length > MAX_TEMPLATE_BODY) return fail(`A message body is text of up to ${MAX_TEMPLATE_BODY} characters`);
        actions.push({ type: 'message', ...(title.trim() ? { title: title.trim() } : {}), ...(body.trim() ? { body: body.trim() } : {}) });
        break;
      }
      default:
        return fail('Each action has a type: notify, escalate, trace or message');
    }
  }

  for (const type of ['notify', 'trace', 'message'] as const) {
    if (actions.filter(action => action.type === type).length > 1) return fail(`An alert has at most one ${type} action`);
  }
  if (actions.filter(action => action.type === 'escalate').length > MAX_ESCALATIONS) return fail(`An alert has at most ${MAX_ESCALATIONS} escalations`);
  return { ok: true, actions };
}

type OlderFields = Partial<Pick<AlertSettings, 'notifyUrls' | 'traceOnFire' | 'traceCooldownMinutes' | 'traceKeepCount' | 'traceKeepDays'>>;

/**
 * A change made through the older fields (the URLs, whether it traces) applied
 * to an alert that has actions, so that the two never disagree.
 */
export function syncActions(actions: AlertAction[], changes: OlderFields): AlertAction[] {
  let next = actions.map(action => ({ ...action })) as AlertAction[];

  if (changes.notifyUrls !== undefined) {
    const at = next.findIndex(action => action.type === 'notify');
    if (at >= 0) next[at] = { ...(next[at] as Extract<AlertAction, { type: 'notify' }>), urls: changes.notifyUrls };
    else if (changes.notifyUrls.length > 0) next = [{ type: 'notify', urls: changes.notifyUrls }, ...next];
  }

  const touchesTrace = changes.traceOnFire !== undefined || changes.traceCooldownMinutes !== undefined || changes.traceKeepCount !== undefined || changes.traceKeepDays !== undefined;
  if (touchesTrace) {
    const at = next.findIndex(action => action.type === 'trace');
    if (changes.traceOnFire === false) {
      if (at >= 0) next.splice(at, 1);
    } else {
      const was = at >= 0 ? (next[at] as Extract<AlertAction, { type: 'trace' }>) : null;
      // Settings alone, on an alert that does not trace, change nothing.
      if (was || changes.traceOnFire === true) {
        const trace: AlertAction = {
          type: 'trace',
          cooldownMinutes: changes.traceCooldownMinutes ?? was?.cooldownMinutes ?? DEFAULT_TRACE_COOLDOWN_MINUTES,
          keepCount: changes.traceKeepCount ?? was?.keepCount ?? DEFAULT_TRACE_KEEP_COUNT,
          keepDays: changes.traceKeepDays ?? was?.keepDays ?? DEFAULT_TRACE_KEEP_DAYS,
        };
        if (at >= 0) next[at] = trace;
        else next.push(trace);
      }
    }
  }
  return next;
}

/** Every URL in an alert's actions, once each: what is checked before it is saved. */
export function allUrlsOf(actions: AlertAction[]): string[] {
  return [...new Set(actions.flatMap(action => (action.type === 'notify' || action.type === 'escalate' ? action.urls : [])))];
}
