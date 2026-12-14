import type { BgpHandover } from '@/types/bgp'
import { exchangeOf, memberOf, sharedExchanges, type ExchangeData } from './exchanges'
import { isPublicAddress } from './prefix'

/**
 * How a probe's network hands its traffic on: the first place a traceroute
 * leaves that network, judged from the address that answered there.
 *
 * - An address on an exchange's peering LAN is the exchange, for certain.
 * - Straight into the next network with no such address points to a private
 *   link (a PNI), as a crossing of an exchange normally leaves its LAN's
 *   address in the trace. Being members of an exchange together says nothing
 *   against that: networks with a PNI usually are.
 * - Into a network that is not the one announcing the prefix is transit.
 *
 * Nobody publishes PNIs, so one is only ever likely, until it is confirmed by
 * hand. Where the trace cannot tell, it says so rather than guess.
 */

/** A network pair, as a confirmed PNI is kept: the probe's network, then the other. */
export interface PniPair {
  from: number
  to: number
}

export interface HandoverHop {
  hop: number
  address: string | null
  /** Its network: null when it has none known, undefined while it is being looked up. */
  asn: number | null | undefined
}

export interface HandoverInput {
  hops: readonly HandoverHop[]
  /** The address traced to: it answers for itself, not for the link into its network. */
  destination: string
  /** The probe's own networks. */
  home: readonly number[]
  /** The networks announcing the prefix. */
  origins: readonly number[]
  exchanges: ExchangeData | null
  /** The data centres two networks are both in: undefined while that is being looked up. */
  sharedFacilities: (a: number, b: number) => string[] | undefined
  confirmed: readonly PniPair[]
}

function isConfirmed(pairs: readonly PniPair[], a: number, b: number): boolean {
  return pairs.some(pair => (pair.from === a && pair.to === b) || (pair.from === b && pair.to === a))
}

export function handoverOf(input: HandoverInput): BgpHandover {
  const { hops, destination, home, origins, exchanges, sharedFacilities, confirmed } = input
  const blank: BgpHandover = {
    kind: 'unclear', why: 'no-handover', from: home[0] ?? null, to: null, exchange: null, address: null, hop: null,
    confirmed: false, sharedExchanges: [], facilities: [],
  }
  if (home.length === 0) return { ...blank, why: 'looking-up' }

  let from = home[0]
  // Whether a hop between the probe's network and the next one is missing, or has no network known.
  let gap: BgpHandover['why'] = null
  for (const { hop, address, asn } of hops) {
    if (!address) {
      gap = 'no-answer'
      continue
    }
    const lan = exchangeOf(address, exchanges?.lans ?? [])
    if (lan) {
      const to = memberOf(address, exchanges?.ports ?? {}) ?? hops.find(each => each.hop > hop && each.asn && !home.includes(each.asn))?.asn ?? null
      return {
        ...blank, kind: 'exchange', why: null, from, to, exchange: lan.exchange.name, address, hop,
        confirmed: to !== null && isConfirmed(confirmed, from, to),
      }
    }
    // Private addresses are the probe's own side: its network, or the one it sits behind.
    if (!isPublicAddress(address)) {
      gap = null
      continue
    }
    if (asn === undefined || asn === null) {
      gap = asn === undefined ? 'looking-up' : 'no-answer'
      continue
    }
    if (home.includes(asn)) {
      from = asn
      gap = null
      continue
    }

    const shared = exchanges ? sharedExchanges(from, asn, exchanges).map(exchange => exchange.name) : []
    const found = { ...blank, from, to: asn, address, hop, sharedExchanges: shared }
    if (isConfirmed(confirmed, from, asn)) {
      return { ...found, kind: 'pni', why: null, confirmed: true, facilities: sharedFacilities(from, asn) ?? [] }
    }
    if (gap === 'looking-up') return { ...found, why: gap }
    if (origins.length > 0 && !origins.includes(asn)) return { ...found, kind: 'transit', why: null }
    if (!exchanges || exchanges.lans.length === 0) return { ...found, why: 'no-exchanges' }
    if (gap) return { ...found, why: gap }
    const facilities = sharedFacilities(from, asn)
    if (shared.length > 0) {
      // Reached in one step, the destination answers from its own address however it was crossed to.
      if (address === destination) return { ...found, why: 'destination', facilities: facilities ?? [] }
      if (facilities === undefined) return { ...found, why: 'looking-up' }
      if (facilities.length === 0) return { ...found, why: 'no-facility' }
    }
    return { ...found, kind: 'likely-pni', why: null, facilities: facilities ?? [] }
  }
  if (gap === 'looking-up') return { ...blank, from, why: gap }
  return origins.some(asn => home.includes(asn)) ? { ...blank, from, kind: 'own', why: null } : { ...blank, from }
}

/** Whether a handover is over a private link, confirmed or likely. */
export function isPrivate(handover: Pick<BgpHandover, 'kind'>): boolean {
  return handover.kind === 'pni' || handover.kind === 'likely-pni'
}
