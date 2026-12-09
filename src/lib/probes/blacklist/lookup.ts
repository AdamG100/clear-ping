import { Resolver } from 'node:dns/promises'
import type { BlacklistHit, BlacklistListResult, BlacklistReading } from '@/types/probe'
import { reverseAddress, type BlacklistSubject } from './address'
import { isSndsList, meaningOf, needsKeyWhy, zoneFor, type BlacklistList } from './lists'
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

/** Addresses kept for one list: a network can be on a list at every address. */
const MAX_HITS = 50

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

/** What is asked of a list about the subject: each of its addresses it takes, or each domain. */
function itemsFor(subject: BlacklistSubject, list: BlacklistList): { label: string; address: string }[] {
  if (list.kind === 'domain') return subject.domains.map(domain => ({ label: domain, address: domain }))
  return subject.ips
    .filter(address => !address.includes(':') || (list.ipv6 && !isSndsList(list)))
    .map(address => ({ label: reverseAddress(address), address }))
}

/**
 * Ask the lists about a subject: each list is asked about the addresses (or
 * domains) it takes, and the reading holds a result for every list asked. Lists
 * of domains are asked about the domains alone, lists of addresses about the
 * addresses, and IPv6 addresses only of the lists that take them. At most
 * `MAX_IN_FLIGHT` lists are asked at once, and the addresses within a list are
 * taken one after another.
 */
export async function checkBlacklists(subject: BlacklistSubject, options: BlacklistLookupOptions): Promise<BlacklistReading> {
  const resolver = resolverFor(options)
  const feeds = options.snds ?? null
  const hasIpv4 = subject.ips.some(address => !address.includes(':'))
  // Without a key the SNDS lists are not asked: they read as not answering, and say a key is needed.
  const sndsKeyMissing = !feeds && hasIpv4 && options.lists.some(list => list.kind === 'ip' && isSndsList(list))
  const lists = options.lists

  const results = new Map<string, BlacklistListResult>()

  function settle(list: BlacklistList, hits: BlacklistHit[], failure: string | undefined): void {
    if (hits.length > 0) {
      results.set(list.id, {
        list: list.id,
        state: 'listed',
        hits: hits.slice(0, MAX_HITS),
        ...(hits.length > MAX_HITS ? { hitCount: hits.length } : {}),
      })
    } else if (failure !== undefined) {
      results.set(list.id, { list: list.id, state: 'unanswered', why: failure })
    } else {
      results.set(list.id, { list: list.id, state: 'clean' })
    }
  }

  /** The SNDS lists are answered from feeds read already: nothing is asked. */
  function checkSndsList(list: BlacklistList, feeds: SndsFeeds): void {
    const hits: BlacklistHit[] = []
    let failure: string | undefined
    for (const address of subject.ips.filter(each => !each.includes(':'))) {
      const answer = askSnds(list, address, feeds)
      if (answer.state === 'listed') hits.push({ address, codes: [], ...(answer.reason ? { reason: answer.reason } : {}) })
      else if (answer.state === 'unknown') failure = answer.why
    }
    settle(list, hits, failure)
  }

  async function checkList(list: BlacklistList): Promise<void> {
    if (isSndsList(list)) {
      if (!hasIpv4) return
      if (feeds) checkSndsList(list, feeds)
      else results.set(list.id, { list: list.id, state: 'unanswered', why: needsKeyWhy(list), needsKey: true })
      return
    }
    const items = itemsFor(subject, list)
    if (items.length === 0) return // nothing it can be asked, such as an IPv6 address of a list of IPv4 ones

    const zone = zoneFor(list, options.dqsKey)
    const hits: BlacklistHit[] = []
    let failure: string | undefined
    let inARow = 0

    for (const item of items) {
      const name = `${item.label}.${zone}`
      const answer = await ask(resolver, list, name)
      if (answer.state === 'listed') {
        inARow = 0
        const reason = await reasonFor(resolver, name)
        const meaning = meaningOf(list, answer.codes)
        hits.push({
          address: item.address,
          codes: answer.codes,
          ...(meaning.length > 0 ? { meaning } : {}),
          ...(reason ? { reason } : {}),
        })
      } else if (answer.state === 'unknown') {
        failure = answer.why
        if (++inARow >= GIVE_UP_AFTER) break
      } else {
        inARow = 0
      }
    }
    settle(list, hits, failure)
  }

  const queue = [...lists]
  const workers = Array.from({ length: Math.min(MAX_IN_FLIGHT, queue.length) }, async () => {
    for (let list = queue.shift(); list; list = queue.shift()) await checkList(list)
  })
  await Promise.all(workers)

  // In the order of the catalogue, whichever finished first.
  const ordered = lists.flatMap(list => results.get(list.id) ?? [])
  const checked = ordered.filter(result => result.state !== 'unanswered').length

  return {
    checked,
    results: ordered,
    addresses: subject.ips.length + subject.domains.length,
    ...(sndsKeyMissing ? { sndsKeyMissing: true as const } : {}),
    ...(checked === 0 ? { lookup: 'error' as const } : {}),
  }
}
