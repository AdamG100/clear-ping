import type { HttpHeader, ProbeConfig } from '@/types/probe'
import { isIpv4, isIpv6 } from '../host'
import { parseBlacklistTarget } from './address'
import { DEFAULT_BLACKLIST_HOURS, MAX_BLACKLIST_HOURS, MIN_BLACKLIST_HOURS } from './cadence'
import { isBlacklistId, isDefaultChoice, listsFor, BLACKLISTS } from './lists'

/**
 * A blacklist monitor's settings: how often it asks, which lists, which DNS
 * server, and the Spamhaus DQS key.
 *
 * The key is a secret, so it is kept the way a request header's value is (apart
 * from the monitor's settings, never shown or exported), as a header called
 * `dqs-key`: what the settings hold is the name alone. Pure, with no Node
 * imports: the add-monitor dialog checks it as you type.
 */

export const DQS_KEY_HEADER = 'dqs-key'

const DQS_KEY_SHAPE = /^[A-Za-z0-9]{6,64}$/

export type BlacklistSettings = { ok: true; config: ProbeConfig } | { ok: false; error: string }

/** The DQS key in a monitor's settings, once its value has been put back. */
export function dqsKeyOf(config: ProbeConfig | undefined): string | undefined {
  return config?.headers?.find(header => header.name.toLowerCase() === DQS_KEY_HEADER)?.value || undefined
}

/** Whether a monitor's settings say it has a DQS key (its value is kept apart, and never shown). */
export function hasDqsKey(config: ProbeConfig | undefined): boolean {
  return config?.headers?.some(header => header.name.toLowerCase() === DQS_KEY_HEADER) ?? false
}

export function validateBlacklistSettings(host: string, input: Record<string, unknown>): BlacklistSettings {
  const parsed = parseBlacklistTarget(host)
  if (!parsed.ok) return { ok: false, error: parsed.error }
  const { ips, domains } = parsed.subject
  const config: ProbeConfig = {}

  const hours = input.checkHours
  if (hours !== undefined && hours !== null && hours !== '') {
    if (typeof hours !== 'number' || !Number.isInteger(hours) || hours < MIN_BLACKLIST_HOURS || hours > MAX_BLACKLIST_HOURS) {
      return { ok: false, error: `Check every ${MIN_BLACKLIST_HOURS} to ${MAX_BLACKLIST_HOURS} hours, in whole hours` }
    }
    if (hours !== DEFAULT_BLACKLIST_HOURS) config.checkHours = hours
  }

  if (input.lists !== undefined && input.lists !== null) {
    if (!Array.isArray(input.lists) || !input.lists.every(isBlacklistId)) {
      return { ok: false, error: 'The lists must be the ids of lists ClearPing knows' }
    }
    const ids = new Set(input.lists as string[])
    const chosen = BLACKLISTS.filter(list => ids.has(list.id)).map(list => list.id)
    if (ips.length > 0 && listsFor('ip', chosen).length === 0) return { ok: false, error: 'Choose at least one list of addresses' }
    if (domains.length > 0 && listsFor('domain', chosen).length === 0) return { ok: false, error: 'Choose at least one list of domains' }
    if (!isDefaultChoice('ip', chosen) || !isDefaultChoice('domain', chosen)) config.lists = chosen
  }

  const resolver = typeof input.resolver === 'string' ? input.resolver.trim() : ''
  if (resolver) {
    if (!isIpv4(resolver) && !isIpv6(resolver)) return { ok: false, error: 'The DNS server must be an IP address, such as 192.0.2.53' }
    config.resolver = resolver
  }

  const given = Array.isArray(input.headers)
    ? (input.headers as HttpHeader[]).find(header => typeof header?.name === 'string' && header.name.toLowerCase() === DQS_KEY_HEADER)
    : undefined
  const key = typeof input.dqsKey === 'string' && input.dqsKey.trim() ? input.dqsKey.trim() : given?.value?.trim() || undefined
  if (key !== undefined) {
    if (!DQS_KEY_SHAPE.test(key)) return { ok: false, error: 'A Spamhaus DQS key is letters and numbers only' }
    config.headers = [{ name: DQS_KEY_HEADER, value: key }]
  } else if (given && input.dqsKey === undefined) {
    // Kept by name: its value stays where it is stored.
    config.headers = [{ name: DQS_KEY_HEADER }]
  }

  return { ok: true, config }
}
