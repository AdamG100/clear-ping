import { classifyHost, isIpv4, isIpv6, normalizeHost } from '../host'

/**
 * What a blacklist monitor is about, read from the address it is given: one
 * IPv4 address, an IPv4 network (a /24 or smaller) or a range of at most 256
 * addresses, an IPv6 address, or a domain name.
 *
 * Pure, with no Node imports: the add-monitor dialog checks it as you type.
 */

/** The most addresses one monitor covers: a /24. */
export const MAX_BLACKLIST_ADDRESSES = 256

export type BlacklistSubject =
  | { kind: 'ip'; addresses: string[]; text: string }
  | { kind: 'domain'; domain: string; text: string }

export type BlacklistSubjectResult = { ok: true; subject: BlacklistSubject } | { ok: false; error: string }

const WHAT = 'Enter an IP address, an IPv4 range (192.0.2.0/24 or 192.0.2.1 - 192.0.2.20, at most 256 addresses) or a domain name'

const toNumber = (address: string): number => address.split('.').reduce((sum, part) => sum * 256 + Number(part), 0)

const toAddress = (value: number): string => [24, 16, 8, 0].map(shift => Math.floor(value / 2 ** shift) % 256).join('.')

function between(first: number, last: number, text: string): BlacklistSubjectResult {
  if (last < first) return { ok: false, error: 'The range ends before it starts' }
  const count = last - first + 1
  if (count > MAX_BLACKLIST_ADDRESSES) return { ok: false, error: `A monitor covers at most ${MAX_BLACKLIST_ADDRESSES} addresses, and this range has ${count}` }
  return { ok: true, subject: { kind: 'ip', addresses: Array.from({ length: count }, (_, index) => toAddress(first + index)), text } }
}

export function parseBlacklistTarget(input: string): BlacklistSubjectResult {
  const value = normalizeHost(input ?? '')
  if (!value) return { ok: false, error: WHAT }

  const cidr = /^(\d{1,3}(?:\.\d{1,3}){3})\/(\d{1,2})$/.exec(value)
  if (cidr) {
    const bitsInMask = Number(cidr[2])
    if (!isIpv4(cidr[1])) return { ok: false, error: `${cidr[1]} is not an IPv4 address` }
    if (bitsInMask < 24 || bitsInMask > 32) return { ok: false, error: 'A network can be a /24 to a /32: anything larger is more than 256 addresses' }
    const size = 2 ** (32 - bitsInMask)
    const first = Math.floor(toNumber(cidr[1]) / size) * size
    return between(first, first + size - 1, size === 1 ? toAddress(first) : `${toAddress(first)}/${bitsInMask}`)
  }

  const range = /^(\d{1,3}(?:\.\d{1,3}){3})\s*-\s*(\d{1,3}(?:\.\d{1,3}){3})$/.exec(value)
  if (range) {
    if (!isIpv4(range[1]) || !isIpv4(range[2])) return { ok: false, error: 'Both ends of a range must be IPv4 addresses' }
    return between(toNumber(range[1]), toNumber(range[2]), `${range[1]}-${range[2]}`)
  }

  switch (classifyHost(value)) {
    case 'ipv4':
      return { ok: true, subject: { kind: 'ip', addresses: [value], text: value } }
    case 'ipv6':
      if (value.includes('%')) return { ok: false, error: 'An IPv6 address with a zone is not a public address' }
      return { ok: true, subject: { kind: 'ip', addresses: [value.toLowerCase()], text: value.toLowerCase() } }
    case 'hostname': {
      const domain = value.replace(/\.$/, '').toLowerCase()
      if (!domain.includes('.')) return { ok: false, error: 'Enter a domain name with its ending, such as example.net' }
      if (domain.length > 253 || domain.split('.').some(label => label === '' || label.length > 63)) return { ok: false, error: 'That is not a domain name' }
      return { ok: true, subject: { kind: 'domain', domain, text: domain } }
    }
    default:
      return { ok: false, error: WHAT }
  }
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
