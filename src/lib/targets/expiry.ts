import type { LatestMeasurement, MonitorExpiry, ProbeDetails } from '@/types/probe'

/**
 * When what a monitor watches runs out: a certificate, or a domain's
 * registration. Worked out in one place, so a monitor's own page and the tables
 * it is listed in count the same days. Pure, so the browser runs it.
 */

const DAY_MS = 24 * 60 * 60 * 1000
/** Fewer days left than this is close: time to check it renews. */
export const SOON_DAYS = 30

/** Whole days left as of a reading, negative once it has run out. */
export function daysLeftAt(expiresAt: number, asOf: Date | number): number {
  return Math.floor((expiresAt - (asOf instanceof Date ? asOf.getTime() : asOf)) / DAY_MS)
}

type Reading = Pick<LatestMeasurement, 'timestamp' | 'details'>

function expiryFromDetails(details: ProbeDetails | undefined, asOf: Date): MonitorExpiry | undefined {
  const { certificate, domain } = details ?? {}
  if (certificate) {
    return {
      ...(certificate.validTo !== undefined ? { expiresAt: certificate.validTo, daysLeft: daysLeftAt(certificate.validTo, asOf) } : {}),
      heldWith: certificate.issuer,
    }
  }
  if (domain?.lookup === 'unregistered') return { unregistered: true }
  if (domain && domain.lookup === undefined) {
    return {
      ...(domain.expiresAt !== undefined ? { expiresAt: domain.expiresAt, daysLeft: daysLeftAt(domain.expiresAt, asOf) } : {}),
      heldWith: domain.registrar,
    }
  }
  return undefined
}

/**
 * What a monitor's newest reading says of when it runs out, or undefined where
 * it says nothing. Measured from several places, or over both address
 * families, a server can present a different certificate to each: the one that
 * runs out first is the one to act on.
 */
export function expiryOf(latest: (Reading & Pick<LatestMeasurement, 'byFamily' | 'byProbe'>) | undefined): MonitorExpiry | undefined {
  if (!latest) return undefined
  const probes = latest.byProbe ? Object.values(latest.byProbe) : []
  const readings: Reading[] = [latest, ...probes, ...[latest, ...probes].flatMap(reading => Object.values(reading.byFamily ?? {}))]
  const found = readings.flatMap(reading => expiryFromDetails(reading.details, reading.timestamp) ?? [])
  return found.reduce<MonitorExpiry | undefined>(
    (first, next) => (first === undefined || (next.expiresAt ?? Infinity) < (first.expiresAt ?? Infinity) ? next : first),
    undefined
  )
}

/** "214 days left", "3 days ago", "No expiry date": short enough for a table. */
export function expiryText(expiry: MonitorExpiry | undefined): string {
  if (!expiry || expiry.unregistered) return '—'
  if (expiry.daysLeft === undefined) return 'No expiry date'
  const days = Math.abs(expiry.daysLeft)
  return `${days} day${days === 1 ? '' : 's'} ${expiry.daysLeft < 0 ? 'ago' : 'left'}`
}

/** What the soonest-first order goes by: a domain nobody holds comes before any date, and no date comes last. */
export function expiryRank(expiry: MonitorExpiry | undefined): number | null {
  if (expiry?.unregistered) return Number.MIN_SAFE_INTEGER
  return expiry?.daysLeft ?? null
}
