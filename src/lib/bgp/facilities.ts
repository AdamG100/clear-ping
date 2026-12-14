import { askPeeringDb } from './exchanges'

/**
 * The data centres a network is in, by PeeringDB: where two networks could
 * have a private link. Asked for one network at a time, in the background,
 * and kept for a day; until one is known the answer is undefined.
 */

const REFRESH_MS = 24 * 60 * 60 * 1000
const RETRY_MS = 15 * 60 * 1000

interface Held {
  until: number
  names: Map<number, string> | undefined
}

const held = new Map<number, Held>()
/** One at a time: PeeringDB turns away those who ask too often. */
let queue: Promise<void> = Promise.resolve()

function facilitiesOf(asn: number, now: number): Map<number, string> | undefined {
  const known = held.get(asn)
  if (known && known.until > now) return known.names
  // Held at once, so that asking again while it is read does not read it twice.
  const next: Held = { until: now + RETRY_MS, names: known?.names }
  held.set(asn, next)
  queue = queue.then(async () => {
    try {
      // Through the network, not netfac by its ASN: PeeringDB ignores that filter and answers with every network's.
      const networks = await askPeeringDb<{ asn: number; netfac_set?: { fac_id: number; name: string }[] }>(`net?asn=${asn}&depth=2`)
      const network = networks.find(each => each.asn === asn)
      next.names = new Map((network?.netfac_set ?? []).map(row => [row.fac_id, row.name]))
      next.until = Date.now() + REFRESH_MS
    } catch (error) {
      console.warn(`[BGP] Could not read the data centres of AS${asn} from PeeringDB:`, error instanceof Error ? error.message : error)
    }
  })
  return next.names
}

/** The data centres both networks are in, or undefined while either is still to be read. */
export function sharedFacilities(a: number, b: number, now = Date.now()): string[] | undefined {
  const ours = facilitiesOf(a, now)
  const theirs = facilitiesOf(b, now)
  if (!ours || !theirs) return undefined
  return [...ours].filter(([id]) => theirs.has(id)).map(([, name]) => name)
}
