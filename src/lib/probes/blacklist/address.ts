import { classifyHost, isIpv4, isIpv6, normalizeHost } from '../host'

/**
 * What a blacklist monitor is about, read from the address it is given: a list
 * of IPv4 addresses, IPv4 networks (a /24 or smaller) and ranges, IPv6
 * addresses and domain names, separated by commas, spaces or new lines, at most
 * 256 addresses in all once the ranges are spelled out.
 *
 * Pure, with no Node imports: the add-monitor dialog checks it as you type.
 */

/** The most addresses (and domains) one monitor covers: a /24's worth. */
export const MAX_BLACKLIST_ADDRESSES = 256

export interface BlacklistSubject {
  /** Every IP address, ranges spelled out, without repeats. */
  ips: string[]
  /** Every domain, without repeats. */
  domains: string[]
  /** What is stored as the monitor's address: the items as given, tidied, comma separated. */
  text: string
}

export type BlacklistSubjectResult = { ok: true; subject: BlacklistSubject } | { ok: false; error: string }

const WHAT = 'Enter IP addresses, IPv4 ranges (192.0.2.0/24 or 192.0.2.1-192.0.2.20) and domain names, separated by commas'

const toNumber = (address: string): number => address.split('.').reduce((sum, part) => sum * 256 + Number(part), 0)

const toAddress = (value: number): string => [24, 16, 8, 0].map(shift => Math.floor(value / 2 ** shift) % 256).join('.')

type Item = { ok: true; ips: string[]; domain?: string; text: string } | { ok: false; error: string }

const range = (first: number, last: number, text: string, item: string): Item => {
  if (last < first) return { ok: false, error: `${item}: the range ends before it starts` }
  const count = last - first + 1
  if (count > MAX_BLACKLIST_ADDRESSES) return { ok: false, error: `${item}: a range is at most ${MAX_BLACKLIST_ADDRESSES} addresses, and this has ${count}` }
  return { ok: true, ips: Array.from({ length: count }, (_, index) => toAddress(first + index)), text }
}

/** One item of the list: an address, a network, a range or a domain. */
function parseItem(item: string): Item {
  const cidr = /^(\d{1,3}(?:\.\d{1,3}){3})\/(\d{1,2})$/.exec(item)
  if (cidr) {
    const bitsInMask = Number(cidr[2])
    if (!isIpv4(cidr[1])) return { ok: false, error: `${item} is not an IPv4 network` }
    if (bitsInMask < 24 || bitsInMask > 32) return { ok: false, error: `${item}: a network can be a /24 to a /32, as anything larger is more than 256 addresses` }
    const size = 2 ** (32 - bitsInMask)
    const first = Math.floor(toNumber(cidr[1]) / size) * size
    return range(first, first + size - 1, size === 1 ? toAddress(first) : `${toAddress(first)}/${bitsInMask}`, item)
  }

  const between = /^(\d{1,3}(?:\.\d{1,3}){3})-(\d{1,3}(?:\.\d{1,3}){3})$/.exec(item)
  if (between) {
    if (!isIpv4(between[1]) || !isIpv4(between[2])) return { ok: false, error: `${item}: both ends of a range must be IPv4 addresses` }
    return range(toNumber(between[1]), toNumber(between[2]), `${between[1]}-${between[2]}`, item)
  }

  switch (classifyHost(item)) {
    case 'ipv4':
      return { ok: true, ips: [item], text: item }
    case 'ipv6':
      if (item.includes('%')) return { ok: false, error: `${item} has a zone, which is not a public address` }
      return { ok: true, ips: [item.toLowerCase()], text: item.toLowerCase() }
    case 'hostname': {
      const domain = item.replace(/\.$/, '').toLowerCase()
      if (!domain.includes('.')) return { ok: false, error: `${item} needs its ending, such as example.net` }
      if (domain.length > 253 || domain.split('.').some(label => label === '' || label.length > 63)) return { ok: false, error: `${item} is not a domain name` }
      return { ok: true, ips: [], domain, text: domain }
    }
    default:
      return { ok: false, error: `${item} is not an IP address, a range or a domain name` }
  }
}

/** The items of what was typed: split on commas, spaces and new lines, with "a - b" kept as one range. */
export function blacklistItems(input: string): string[] {
  return (input ?? '')
    .replace(/(\d{1,3}(?:\.\d{1,3}){3})\s*-\s*(?=\d{1,3}\.)/g, '$1-')
    .split(/[\s,;]+/)
    .map(item => normalizeHost(item))
    .filter(Boolean)
}

export function parseBlacklistTarget(input: string): BlacklistSubjectResult {
  const items = blacklistItems(input)
  if (items.length === 0) return { ok: false, error: WHAT }

  const seen = new Set<string>()
  const ips: string[] = []
  const domains: string[] = []
  const kept: string[] = []
  for (const each of items) {
    const item = parseItem(each)
    if (!item.ok) return item
    const fresh = item.domain ? !seen.has(item.domain) : item.ips.some(address => !seen.has(address))
    if (!fresh) continue
    if (item.domain) {
      seen.add(item.domain)
      domains.push(item.domain)
    } else {
      for (const address of item.ips) if (!seen.has(address)) { seen.add(address); ips.push(address) }
    }
    kept.push(item.text)
    if (ips.length + domains.length > MAX_BLACKLIST_ADDRESSES) {
      return { ok: false, error: `A monitor covers at most ${MAX_BLACKLIST_ADDRESSES} addresses and domains in all, and ${each} takes it past that` }
    }
  }
  return { ok: true, subject: { ips, domains, text: kept.join(', ') } }
}

/** A stored address as a short phrase for a badge or a list: the first few items and how many more. */
export function summariseAddresses(text: string, shown = 2): string {
  const items = text.split(',').map(item => item.trim()).filter(Boolean)
  return items.length <= shown ? items.join(', ') : `${items.slice(0, shown).join(', ')} +${items.length - shown} more`
}

/** The address as a blocklist wants it: the octets backwards. */
export function reverseIpv4(address: string): string {
  return address.split('.').reverse().join('.')
}

/** All 32 hex digits of an IPv6 address. */
export function expandIpv6(address: string): string {
  const bare = address.split('%')[0].toLowerCase()
  if (!isIpv6(bare)) throw new Error(`${address} is not an IPv6 address`)
  let text = bare
  const last = text.slice(text.lastIndexOf(':') + 1)
  if (last.includes('.')) {
    const [a, b, c, d] = last.split('.').map(Number)
    text = `${text.slice(0, text.lastIndexOf(':') + 1)}${((a << 8) | b).toString(16)}:${((c << 8) | d).toString(16)}`
  }
  const [head, tail] = text.split('::')
  const first = head ? head.split(':') : []
  const second = tail === undefined ? [] : tail ? tail.split(':') : []
  const groups = tail === undefined ? first : [...first, ...Array(8 - first.length - second.length).fill('0'), ...second]
  return groups.map(group => group.padStart(4, '0')).join('')
}

/** The address as a blocklist wants an IPv6 address: its 32 digits backwards, with a dot between each. */
export function reverseIpv6(address: string): string {
  return expandIpv6(address).split('').reverse().join('.')
}

/** What goes in front of a list's zone for an address. */
export function reverseAddress(address: string): string {
  return address.includes(':') ? reverseIpv6(address) : reverseIpv4(address)
}
