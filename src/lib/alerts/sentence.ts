import type { AlertSettings } from '@/types/probe';
import { ALERT_METRIC_LABELS } from '@/types/probe';
import type { AlertCondition } from '@/types/alert-rules';
import { describeCondition, notifyUrlLabel, OPERATOR_WORDS } from './delivery';
import { describeQuietHours } from './quiet';
import { escalations, repeaters } from './actions';
import { conditionsOf, describeSpread, policyOf } from './rules';

/**
 * An alert read back as sentences, for the editor's summary and the list.
 * Pure: the browser runs it as the form is filled in.
 */

/** Apprise's schemes, by the name people know the service by. */
const SERVICES: Record<string, string> = {
  discord: 'Discord',
  slack: 'Slack',
  tgram: 'Telegram',
  telegram: 'Telegram',
  mailto: 'email',
  mailtos: 'email',
  ntfy: 'ntfy',
  ntfys: 'ntfy',
  msteams: 'Teams',
  json: 'webhook',
  jsons: 'webhook',
  pover: 'Pushover',
  gotify: 'Gotify',
  gotifys: 'Gotify',
  matrix: 'Matrix',
  matrixs: 'Matrix',
  twilio: 'SMS',
  sms: 'SMS',
};

/** The service a notification URL goes to, in a word, never more of the URL than that. */
export function serviceName(url: string): string {
  const label = notifyUrlLabel(url).toLowerCase();
  if (SERVICES[label]) return SERVICES[label];
  if (label.includes('discord')) return 'Discord';
  if (label.includes('slack')) return 'Slack';
  return label;
}

/** The distinct services a list of notification URLs reaches, in the order they were given. */
export function serviceNames(urls: string[]): string[] {
  return [...new Set(urls.map(serviceName))];
}

/** A service name as it reads when shown on its own, in a column or a list: "Email", not "email". */
export function titledService(name: string): string {
  return name.charAt(0).toUpperCase() + name.slice(1);
}

/** The distinct services of a list of notification URLs, each starting with a capital, for showing on their own. */
export function serviceTitles(urls: string[]): string[] {
  return serviceNames(urls).map(titledService);
}

/** "Discord, email" or "Discord and email"; the list as a phrase. */
function listed(names: string[]): string {
  return names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : (names[0] ?? '');
}

type SentenceAlert = Pick<
  AlertSettings,
  'metric' | 'threshold' | 'conditions' | 'combine' | 'forMinutes' | 'consecutiveProbes' | 'policy' | 'spread'
>;

/** What a monitor does to meet one condition: "stops responding", "has latency above 200 ms". */
function verbPhrase(condition: Pick<AlertCondition, 'metric' | 'threshold' | 'operator'>): string {
  if (condition.metric === 'unreachable') return 'stops responding';
  if (condition.metric === 'cronMissed') return 'misses a run';
  if (!condition.operator && condition.metric === 'certExpiry') return `has a certificate expiring within ${condition.threshold} days`;
  if (!condition.operator && condition.metric === 'domainExpiry') return `has a domain expiring within ${condition.threshold} days`;
  const { label, unit, comparison } = ALERT_METRIC_LABELS[condition.metric];
  const word = condition.operator ? OPERATOR_WORDS[condition.operator] : comparison;
  const shown = unit === '%' || unit === '' ? unit : ` ${unit.trim()}`;
  return `has ${label.toLowerCase().replace('http', 'HTTP')} ${word} ${condition.threshold}${shown}`;
}

/** How long a breach must last: "for 3 readings in a row", "for 5 minutes", "on a single reading". */
export function describeHold(alert: Pick<AlertSettings, 'forMinutes' | 'consecutiveProbes'>): string {
  if (alert.forMinutes) return `for ${alert.forMinutes} minute${alert.forMinutes === 1 ? '' : 's'}`;
  return alert.consecutiveProbes === 1 ? 'on a single reading' : `for ${alert.consecutiveProbes} readings in a row`;
}

/** The probes that must agree, as a trailing phrase: "from at least 2 probes"; empty for any one. */
function probePhrase(alert: Pick<AlertSettings, 'policy' | 'spread'>, probeCount: number): string {
  if (probeCount <= 1) return '';
  const policy = policyOf(alert);
  const policyText =
    policy.kind === 'all' ? 'from every probe'
    : policy.kind === 'atLeast' ? `from at least ${policy.count} probes`
    : policy.kind === 'share' ? `from at least ${policy.percent}% of the probes${policy.of === 'healthy' ? ' that are reporting' : ''}`
    : '';
  return [policyText, describeSpread(alert.spread)].filter(Boolean).join(', ');
}

/**
 * The whole alert in a sentence: "Fires when any of 12 monitors stops
 * responding for 3 readings in a row, from at least 2 probes. Sends to Discord."
 * `monitors` is how many are ticked, and `alsoCovers` how many groups or probes
 * add the rest; `probeCount` is how many probes there are, since with one there
 * is nothing to agree.
 */
export function describeAlertSentence(
  alert: SentenceAlert & Partial<Pick<AlertSettings, 'actions' | 'quietHours'>>,
  context: { monitors: number; alsoCovers: number; probeCount: number; notifyUrls: string[] }
): string {
  const conditions = conditionsOf(alert);
  const combine = alert.combine ?? 'any';
  const what =
    conditions.length === 1
      ? verbPhrase(conditions[0])
      : `meets ${combine === 'any' ? 'any' : combine === 'all' ? 'all' : `at least ${combine.atLeast}`} of: ${conditions.map(each => describeCondition(each).toLowerCase()).join(', ')}`;

  const subject =
    context.monitors === 0 && context.alsoCovers === 0 ? 'any monitor you tick'
    : context.monitors === 1 ? 'the monitor'
    : context.monitors === 0 ? `anything in ${context.alsoCovers} group${context.alsoCovers === 1 ? '' : 's'} or probe${context.alsoCovers === 1 ? '' : 's'}`
    : `any of ${context.monitors} monitors`;
  const extra = context.monitors > 0 && context.alsoCovers > 0 ? `, or anything in ${context.alsoCovers} more group${context.alsoCovers === 1 ? '' : 's'} or probe${context.alsoCovers === 1 ? '' : 's'},` : '';

  const fires = [`Fires when ${subject}${extra} ${what} ${describeHold(alert)}`, probePhrase(alert, context.probeCount)].filter(Boolean).join(', ');
  const names = serviceNames(context.notifyUrls);
  const sends = names.length > 0 ? `Sends to ${listed(names)}` : 'Shown here only, nothing is sent';
  const more: string[] = [];
  if (alert.actions) {
    const again = repeaters({ ...alertOlder, ...alert, actions: alert.actions, notifyUrls: context.notifyUrls })[0];
    if (again) more.push(`repeats every ${again.everyMinutes} minutes while it fires`);
    const up = escalations({ ...alertOlder, ...alert, actions: alert.actions, notifyUrls: context.notifyUrls })[0];
    if (up) more.push(`escalates after ${up.afterMinutes} minutes`);
  }
  const quiet = alert.quietHours ? `Quiet ${describeQuietHours(alert.quietHours)}.` : '';
  return [`${fires}.`, `${sends}${more.length > 0 ? `, ${more.join(' and ')}` : ''}.`, quiet].filter(Boolean).join(' ');
}

const alertOlder = { traceOnFire: false, traceCooldownMinutes: 15, traceKeepCount: 10, traceKeepDays: 30 };
