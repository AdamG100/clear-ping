import { Resolver } from 'node:dns/promises'
import type { BlacklistListing, BlacklistReading, BlacklistUnchecked } from '@/types/probe'
import { reverseAddress, type BlacklistSubject } from './address'
import { isSndsList, meaningOf, zoneFor, type BlacklistList } from './lists'
import { askSnds, type SndsFeeds } from './snds'

/**
 * Asking blocklists whether an address or a domain is on them.
 *
 * An answer in 127.0.0.0/8 is an entry, and its TXT record usually says why.
 * "No such name" is not listed. Anything else (a server that failed, did not
 * answer, refused, or gave an address that is not a listing code) is not an
 * answer about the address at all, and is never counted as listed: Spamhaus
 * in particular answers 127.255.255.x when asked through a public resolver or
 * too often, which is the list saying it was not asked properly.
 */

/** How long one query may take. */
export const QUERY_TIMEOUT_MS = 5000

/** Queries in flight at once, so a block of addresses does not flood the resolver. */
export const MAX_IN_FLIGHT = 16

/** Entries kept of a reading: a network can be on every list at every address. */
const MAX_KEPT = 100

/** A list that fails this many queries in a row is not asked any more this round. */
const GIVE_UP_AFTER = 3

/** The two lookups a blocklist needs. `node:dns`'s Resolver is one. */
export interface BlacklistResolver {
  resolve4(name: string): Promise<string[]>
  resolveTxt(name: string): Promise<string[][]>
}

export interface BlacklistLookupOptions {
  /** Ask these lists rather than the usual ones. */
  lists: BlacklistList[]
  /** A Spamhaus DQS key: Spamhaus is then asked at its own servers' name for it. */
  dqsKey?: string
  /** A DNS server to ask through (an IP address). Otherwise this machine's own. */
  resolverAddress?: string
  /** For tests. */
  resolver?: BlacklistResolver
  /** What Microsoft's SNDS feeds say, for its lists. Without it (no key is set) those lists are left out. */
  snds?: SndsFeeds | null
}

type Answer =
  | { state: 'clean' }
  | { state: 'listed'; codes: string[] }
  | { state: 'unknown'; why: string }

/** A DNS error that says the name is not there, which is what "not listed" looks like. */
const isNotFound = (error: unknown): boolean => {
  const code = (error as { code?: string } | null)?.code
  return code === 'ENOTFOUND' || code === 'ENODATA' || code === 'NXDOMAIN'
}

const whyFailed = (error: unknown): string => {
  const code = (error as { code?: string } | null)?.code
  switch (code) {
    case 'ETIMEOUT': case 'ETIMEDOUT': return 'it did not answer in time'
    case 'ESERVFAIL': return 'its server failed to answer'
    case 'EREFUSED': return 'its server refused the question'
    case 'ECONNREFUSED': return 'the resolver could not be reached'
    default: return `the lookup failed${code ? ` (${code})` : ''}`
  }
}

const isLoopback = (address: string) => /^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(address)

/** What a list's answers say, with the refusals and the answers that are not listing codes set apart. */
export function readAnswers(list: BlacklistList, answers: string[]): Answer {
  const refusal = answers.find(address => address.startsWith('127.255.255.') || list.refusals?.includes(address))
  if (refusal) {
    return {
      state: 'unknown',
      why: list.dqs
        ? `it refused the question (${refusal}): it does not answer public resolvers, or this one has asked too much. A Spamhaus DQS key, or a resolver of your own, fixes that`
        : `it refused the question (${refusal}): it may not answer public resolvers, or this one has asked too much. A resolver of your own may fix that`,
    }
  }
  const codes = answers.filter(isLoopback)
  if (codes.length === 0) return { state: 'unknown', why: `it answered with ${answers[0] ?? 'nothing'}, which is not a listing code` }
  // A list that also says good things (HostKarma's whitelist) lists only for some of its codes.
  if (list.listedCodes) {
    const listing = codes.filter(code => list.listedCodes!.includes(code))
    return listing.length > 0 ? { state: 'listed', codes: listing } : { state: 'clean' }
  }
  return { state: 'listed', codes }
}

async function ask(resolver: BlacklistResolver, list: BlacklistList, name: string): Promise<Answer> {
  let answers: string[]
  try {
    answers = await resolver.resolve4(name)
  } catch (error) {
    return isNotFound(error) ? { state: 'clean' } : { state: 'unknown', why: whyFailed(error) }
  }
  return answers.length === 0 ? { state: 'clean' } : readAnswers(list, answers)
}

async function reasonFor(resolver: BlacklistResolver, name: string): Promise<string | undefined> {
  try {
    const records = await resolver.resolveTxt(name)
    const text = records.map(chunks => chunks.join('')).find(record => record.trim())
    return text ? text.trim().slice(0, 300) : undefined
  } catch {
    return undefined
  }
}

function resolverFor(options: BlacklistLookupOptions): BlacklistResolver {
  if (options.resolver) return options.resolver
  const resolver = new Resolver({ timeout: QUERY_TIMEOUT_MS, tries: 1 })
  if (options.resolverAddress) resolver.setServers([options.resolverAddress])
  return resolver
}

/** What is asked of a list about the subject: each address of it, or the domain. */
function nameParts(subject: BlacklistSubject, list: BlacklistList): { label: string; address?: string }[] {
  if (subject.kind === 'domain') return [{ label: subject.domain }]
  return subject.addresses
    .filter(address => !address.includes(':') || list.ipv6)
    .map(address => ({ label: reverseAddress(address), address }))
}

/**
 * Ask the lists about a subject. Lists of the wrong kind are skipped (a domain
 * is not asked of the lists of addresses), and so are IPv6 addresses for lists
 * that do not take them. At most `MAX_IN_FLIGHT` lists are asked at once, and
 * the addresses of a range are taken one after another within a list.
 */
export async function checkBlacklists(subject: BlacklistSubject, options: BlacklistLookupOptions): Promise<BlacklistReading> {
  const resolver = resolverFor(options)
  const kind = subject.kind
  const wanted = options.lists.filter(list => list.kind === kind)
  const feeds = options.snds ?? null
  const lists = wanted.filter(list => !isSndsList(list) || feeds)
  // Without a key the SNDS lists are neither checked nor unchecked: the page says how to add one.
  const sndsKeyMissing = !feeds && subject.kind === 'ip' && subject.addresses.some(address => !address.includes(':')) && wanted.some(isSndsList)

  const listed: BlacklistListing[] = []
  const unchecked: BlacklistUnchecked[] = []
  let checked = 0

  /** The SNDS lists are answered from feeds read already: nothing is asked. */
  function checkSndsList(list: BlacklistList, feeds: SndsFeeds): void {
    const found: BlacklistListing[] = []
    let failure: string | undefined
    for (const address of subject.kind === 'ip' ? subject.addresses.filter(each => !each.includes(':')) : []) {
      const answer = askSnds(list, address, feeds)
      if (answer.state === 'listed') {
        found.push({
          list: list.id,
          name: list.name,
          ...(subject.kind === 'ip' && subject.addresses.length > 1 ? { address } : {}),
          codes: [],
          reason: answer.reason,
          url: list.url,
        })
      } else if (answer.state === 'unknown') failure = answer.why
    }
    if (found.length > 0) {
      listed.push(...found)
      checked++
    } else if (failure !== undefined) {
      unchecked.push({ list: list.id, name: list.name, why: failure })
    } else {
      checked++
    }
  }

  async function checkList(list: BlacklistList): Promise<void> {
    if (isSndsList(list)) {
      if (feeds) checkSndsList(list, feeds)
      return
    }
    const parts = nameParts(subject, list)
    if (parts.length === 0) return // nothing it can be asked, such as an IPv6 address of a list of IPv4 ones

    const zone = zoneFor(list, options.dqsKey)
    const found: BlacklistListing[] = []
    let failure: string | undefined
    let inARow = 0

    for (const part of parts) {
      const name = `${part.label}.${zone}`
      const answer = await ask(resolver, list, name)
      if (answer.state === 'listed') {
        inARow = 0
        const reason = await reasonFor(resolver, name)
        const meaning = meaningOf(list, answer.codes)
        found.push({
          list: list.id,
          name: list.name,
          ...(part.address && subject.kind === 'ip' && subject.addresses.length > 1 ? { address: part.address } : {}),
          codes: answer.codes,
          ...(meaning.length > 0 ? { meaning } : {}),
          ...(reason ? { reason } : {}),
          url: list.url,
        })
      } else if (answer.state === 'unknown') {
        failure = answer.why
        if (++inARow >= GIVE_UP_AFTER) break
      } else {
        inARow = 0
      }
    }

    if (found.length > 0) {
      listed.push(...found)
      checked++
    } else if (failure !== undefined) {
      unchecked.push({ list: list.id, name: list.name, why: failure })
    } else {
      checked++
    }
  }

  const queue = [...lists]
  const workers = Array.from({ length: Math.min(MAX_IN_FLIGHT, queue.length) }, async () => {
    for (let list = queue.shift(); list; list = queue.shift()) await checkList(list)
  })
  await Promise.all(workers)

  const order = new Map(lists.map((list, index) => [list.id, index]))
  const byOrder = (a: { list: string }, b: { list: string }) => (order.get(a.list) ?? 0) - (order.get(b.list) ?? 0)
  listed.sort(byOrder)
  unchecked.sort(byOrder)

  return {
    checked,
    listed: listed.slice(0, MAX_KEPT),
    ...(listed.length > MAX_KEPT ? { more: listed.length - MAX_KEPT } : {}),
    unchecked,
    ...(sndsKeyMissing ? { sndsKeyMissing: true as const } : {}),
    addresses: subject.kind === 'ip' ? subject.addresses.length : 1,
    ...(checked === 0 ? { lookup: 'error' as const } : {}),
  }
}
