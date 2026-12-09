import { Resolver } from 'node:dns/promises'
import type { BlacklistSubject } from './address'

/**
 * What the addresses of a blacklist check are called, for its row on the
 * Blacklists page: the reverse DNS (PTR) name of an address, and the address a
 * domain resolves to. Asked of the first few only, each given a few seconds,
 * and never an error: a name that does not answer is simply not named.
 */

/** Names looked up for one check: more is a range, whose rows have no use for them. */
export const MAX_NAMED = 8

const NAME_TIMEOUT_MS = 3000

export interface NameResolver {
  reverse(address: string): Promise<string[]>
  resolve4(name: string): Promise<string[]>
}

export async function lookupNames(
  subject: BlacklistSubject,
  options: { resolverAddress?: string; resolver?: NameResolver } = {}
): Promise<Record<string, string>> {
  let resolver = options.resolver
  if (!resolver) {
    const own = new Resolver({ timeout: NAME_TIMEOUT_MS, tries: 1 })
    if (options.resolverAddress) own.setServers([options.resolverAddress])
    resolver = own
  }
  const asker = resolver
  const found: Record<string, string> = {}
  const asks = [
    ...subject.ips.slice(0, MAX_NAMED).map(async address => {
      try {
        const [name] = await asker.reverse(address)
        if (name) found[address] = name.replace(/\.$/, '').toLowerCase()
      } catch {
        // No reverse DNS: the address has no name to show.
      }
    }),
    ...subject.domains.slice(0, MAX_NAMED).map(async domain => {
      try {
        const [address] = await asker.resolve4(domain)
        if (address) found[domain] = address
      } catch {
        // Does not resolve to an IPv4 address: nothing to show.
      }
    }),
  ]
  await Promise.all(asks)
  return found
}
