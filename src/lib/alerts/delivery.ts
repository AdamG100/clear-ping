import type { AlertAction, AlertOperator } from '@/types/alert-rules';
import type { AlertSettings } from '@/types/probe';
import { ALERT_METRIC_LABELS } from '@/types/probe';
import { isMachineOnlyAddress } from '@/lib/probes/host';

/**
 * What an alert says, and the URLs it is sent to.
 *
 * Nothing here touches the database or the network, so the browser can use the
 * same wording and the same checks as the server, and a notification can be
 * tested as a plain value. What a notification says is message.ts, and sending one apprise.ts.
 */

/** A condition in a few words: what the list of alerts calls one with no name. */
export function describeCondition(alert: Pick<AlertSettings, 'metric' | 'threshold'> & { operator?: AlertOperator }): string {
  const { label, unit, comparison } = ALERT_METRIC_LABELS[alert.metric];
  if (alert.metric === 'unreachable') return 'Stops responding';
  if (alert.metric === 'cronMissed') return 'Cron job missed a run';
  // Said as it always was unless an operator was chosen.
  if (alert.metric === 'certExpiry' && !alert.operator) return `Certificate expires within ${alert.threshold} days`;
  if (alert.metric === 'domainExpiry' && !alert.operator) return `Domain expires within ${alert.threshold} days`;
  return `${label} ${alert.operator ? OPERATOR_WORDS[alert.operator] : comparison} ${alert.threshold}${unit}`;
}

/** An operator in the words a condition is read in. */
export const OPERATOR_WORDS: Record<AlertOperator, string> = {
  gt: 'above',
  gte: 'at or above',
  lt: 'below',
  lte: 'at or below',
  eq: 'is',
  neq: 'is not',
};

/** What an alert is called: its own name if it was given one. */
export function alertTitle(alert: Pick<AlertSettings, 'name' | 'metric' | 'threshold'>): string {
  return alert.name?.trim() || describeCondition(alert);
}

// ─── Where it is sent ───────────────────────────────────────────────────────

const NOTIFY_URL = /^[a-z][a-z0-9+.-]*:\/\/\S+$/i;

/**
 * Read notification URLs from whatever was typed or sent.
 *
 * Takes a list, or text with the URLs on separate lines. Only that each one is
 * a URL is checked here; whether Apprise has a service by that name, and
 * whether the rest of it makes sense to that service, is for Apprise to say.
 * Returns null if anything in it is not a URL: a typo must be reported, not
 * dropped, or the alert would quietly be sent to fewer places than intended.
 */
export function parseNotifyUrls(input: unknown): string[] | null {
  const tokens = Array.isArray(input)
    ? input.map(String)
    : typeof input === 'string'
      ? input.split(/\s+/)
      : input === undefined || input === null
        ? []
        : null;
  if (!tokens) return null;

  const urls: string[] = [];
  for (const token of tokens) {
    const url = token.trim();
    if (url === '') continue;
    if (!NOTIFY_URL.test(url)) return null;
    if (!urls.includes(url)) urls.push(url);
  }
  return urls;
}

/**
 * A notification URL in a word, for the list of alerts: the service as Apprise
 * spells it (`discord`, `mailto`), or the host of a web address Apprise knows
 * a service by. Never more of the URL than that: the rest of it is what lets
 * anyone holding it post to the channel.
 */
export function notifyUrlLabel(url: string): string {
  const scheme = url.slice(0, Math.max(0, url.indexOf('://'))).toLowerCase();
  if (scheme !== 'http' && scheme !== 'https') return scheme;
  try {
    return new URL(url).hostname;
  } catch {
    return scheme;
  }
}

/**
 * A notification URL with its secrets taken out: what service it is, and no
 * more. These URLs carry tokens and passwords (a Discord webhook's token, a
 * mail account's password), so they are shown whole only to those who may
 * change the alert; anyone else sees `discord://…` or `https://hooks.example/…`.
 */
export function redactNotifyUrl(url: string): string {
  const scheme = url.slice(0, Math.max(0, url.indexOf('://'))).toLowerCase();
  if (!scheme) return '…';
  const label = notifyUrlLabel(url);
  return scheme === 'http' || scheme === 'https' ? `${scheme}://${label}/…` : `${scheme}://…`;
}

/** Several URLs run together, which Apprise takes apart itself: `discord://a/b,json://c`. */
const NEXT_URL = /[\s,;]+(?=[a-z0-9]+:\/\/)/i;

/**
 * Services whose `template=` is the name of a message kept with the service.
 * For every other it is a file, or a web address, that Apprise opens from the
 * machine ClearPing runs on and sends on: whoever writes an alert's URL would
 * be choosing files on the server to read.
 */
const TEMPLATE_IS_AN_ID = new Set(['awswhatsapp', 'notifyre', 'onesignal', 'pushplus', 'wecom', 'sendgrid', 'sendpulse', 'whatsapp'])

/** The name of a setting in a URL as Apprise reads it: decoded, and whatever its case. */
function settingName(pair: string): string {
  // A `+` is a space, but for one in front, which says what kind of setting it is.
  const name = pair.split('=', 1)[0].replace(/(?!^)\+/g, ' ')
  // Spaces and control characters go: Apprise drops more kinds of them than trim() does.
  const bare = (text: string) => text.replace(/[\p{C}\p{Z}]+/gu, '').toLowerCase()
  try {
    return bare(decodeURIComponent(name))
  } catch {
    return bare(name)
  }
}

/** The URLs one by one, each without a `template=` that would have Apprise read a file or fetch an address. */
export function withoutTemplateFiles(urls: string): string[] {
  return urls.split(NEXT_URL).map(url => {
    const query = url.indexOf('?')
    if (query === -1 || TEMPLATE_IS_AN_ID.has(url.slice(0, Math.max(0, url.indexOf('://'))).toLowerCase())) return url
    // `;` parts settings as `&` does.
    const settings = url.slice(query + 1).split(/[&;]/)
    const kept = settings.filter(pair => settingName(pair) !== 'template')
    return kept.length === settings.length ? url : `${url.slice(0, query)}${kept.length > 0 ? `?${kept.join('&')}` : ''}`
  })
}

/** Whether a URL has such a `template=`. */
export function readsTemplateFile(urls: string): boolean {
  return withoutTemplateFiles(urls).join('') !== urls.split(NEXT_URL).join('')
}

/** A host as a browser reads it, whatever way it was written: `2852039166` is `169.254.169.254`. Null if it is not one. */
function readHost(text: string): string | null {
  try {
    return new URL(`http://${text}`).hostname.toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, '') || null;
  } catch {
    return null;
  }
}

/**
 * Every host a notification URL could be sent to, by its service: what stands
 * where a host does, and what is given as a setting (`?smtp=…`). Which part of
 * a URL with more than one `@` in it is the host is read differently by
 * different programs, so each is taken for one. What comes before the first is
 * a user name or a password, and `login` says so: it is not to be looked up.
 */
export function notifyHosts(urls: string): Array<{ service: string; host: string; login: boolean }> {
  return urls.split(NEXT_URL).flatMap(url => {
    const [, scheme, authority, rest] = /^([a-z][a-z0-9+.-]*):[\\/]*([^/?#]*)(.*)$/i.exec(url) ?? [];
    if (!scheme) return [];
    const parts = authority.split(/[@\\]/);
    const query = rest.slice(rest.indexOf('?') + 1);
    return [
      ...parts.map((part, index) => ({ text: part, login: index === 0 && parts.length > 1 })),
      ...(rest.includes('?') ? [...new URLSearchParams(query).values()] : []).map(value => ({ text: value.replace(/^[a-z][a-z0-9+.-]*:\/\//i, ''), login: true })),
    ].flatMap(({ text, login }) => {
      const host = text ? readHost(text) : null;
      return host ? [{ service: scheme.toLowerCase(), host, login }] : [];
    });
  });
}

/**
 * Whether a URL would have ClearPing call an address only its own machine can
 * reach: a link-local one, or a cloud provider's metadata service, which hands
 * out the machine's credentials. No notification service lives at one, so this
 * goes for every service, whether or not it is one that takes a host. A name
 * that leads to such an address is for apprise.ts, which can look it up.
 */
export function reachesMachineOnly(url: string): boolean {
  return notifyHosts(url).some(({ host }) => isMachineOnlyAddress(host));
}

/** The URLs of actions, mapped one by one: to redact them, or to put the real ones back. */
export function mapActionUrls(actions: AlertAction[], change: (url: string) => string): AlertAction[] {
  return actions.map(action => (action.type === 'notify' || action.type === 'escalate' ? { ...action, urls: action.urls.map(change) } : action));
}

/** An alert as it may be shown: its URLs whole only when `whole`, to whoever may change alerts. */
export function alertAsShown<T extends { notifyUrls: string[]; actions?: AlertAction[] }>(alert: T, whole: boolean): T {
  if (whole) return alert;
  return { ...alert, notifyUrls: alert.notifyUrls.map(redactNotifyUrl), ...(alert.actions ? { actions: mapActionUrls(alert.actions, redactNotifyUrl) } : {}) };
}

/**
 * A redacted URL sent back in place of the one it hides: the edit form is
 * filled with what the page was shown, so saving an alert without touching its
 * URLs sends them back redacted. Each such URL is swapped for the real one it
 * was made from; anything else is taken as typed.
 */
export function restoreRedacted(submitted: string[], existing: string[]): string[] {
  return submitted.map(url => existing.includes(url) ? url : (existing.find(real => redactNotifyUrl(real) === url) ?? url));
}

/** Discord's own addresses for a webhook, which Apprise takes as they are. */
const DISCORD_WEBHOOK = /^https?:\/\/(?:(?:ptb|canary)\.)?discord(?:app)?\.com\/api(?:\/v\d+)?\/webhooks\//i;

/**
 * Services Apprise posts as a card (an embed) only when the URL asks for
 * Markdown, and as a line of plain text otherwise. Guilded is Discord's
 * plugin under another name.
 */
const EMBED_SCHEMES = new Set(['discord', 'guilded']);

/** A URL that Apprise sends with its Discord plugin: Discord's own, or Guilded's. */
export function isDiscordUrl(url: string): boolean {
  const scheme = url.slice(0, Math.max(0, url.indexOf('://'))).toLowerCase();
  return EMBED_SCHEMES.has(scheme) || DISCORD_WEBHOOK.test(url);
}

/**
 * A notification URL as it is handed to Apprise: one for a service that can
 * show an alert as an embed asks for one. The embed is coloured red or green
 * by whether the alert is firing or has cleared, and carries the title and
 * the details on their own lines, where plain text runs them together.
 *
 * Only where the URL says nothing of its own about the format: one that
 * asks for plain text (`format=text`) keeps it. What is stored is never
 * changed; this is applied on the way out.
 *
 * Slack and Teams need nothing: Apprise sends them a coloured attachment or
 * card whatever the format.
 */
export function withEmbeds(url: string): string {
  if (!isDiscordUrl(url)) return url;

  const query = url.indexOf('?');
  if (query !== -1 && /(?:^|&)format=/i.test(url.slice(query + 1))) return url;
  return `${url}${query === -1 ? '?' : url.endsWith('?') || url.endsWith('&') ? '' : '&'}format=markdown`;
}
