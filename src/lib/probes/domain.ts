import type { DomainReading, ProbeResult } from '@/types/probe';
import { classifyHost, normalizeHost } from './host';
import { failedProbe } from './result';
import { lookUpDomain, type LookupEnvironment } from './domain/lookup';
import { logReading } from './log';

/**
 * Domain expiry probe.
 *
 * Asks the registry of the domain (over RDAP) whether it is registered and
 * until when. It is up while the domain is registered and has not run out,
 * with the days left and the registrar kept in the reading, and down with the
 * reason when no registration is found or it has expired. Registries are
 * asked from the dashboard only, once or twice a day, whatever interval the
 * monitor is given.
 *
 * Two outcomes are not about the domain and are not kept as readings (see
 * `isNotRecorded`): a registry that has no RDAP service (the domain
 * "can't be looked up", a state of its own rather than down) and a lookup
 * that failed (the registry or IANA could not be reached).
 */

const DAY_MS = 86_400_000;

const date = (time: number) => new Date(time).toISOString().slice(0, 10);

/** A result that says what the lookup could not find out, and is neither up nor down. */
export function isNotRecorded(result: Pick<ProbeResult, 'details'>): boolean {
  const lookup = result.details?.domain?.lookup;
  return lookup === 'unsupported' || lookup === 'error';
}

export async function executeDomainProbe(
  targetId: string,
  host: string,
  environment: LookupEnvironment = {}
): Promise<ProbeResult> {
  const timestamp = new Date((environment.now ?? Date.now)());
  const name = normalizeHost(host);
  if (classifyHost(name) !== 'hostname' || !name.includes('.')) return failedProbe(targetId, timestamp, `${host} is not a domain name`);

  const found = await lookUpDomain(name, environment);

  switch (found.state) {
    case 'unsupported':
      return failedProbe(targetId, timestamp, `.${found.suffix} has no RDAP service, so ${name} cannot be looked up`, {
        details: { domain: { name, lookup: 'unsupported', status: [] } },
      });

    case 'error':
      console.log(`[Domain] ${name}: ${found.message}`);
      return failedProbe(targetId, timestamp, `The lookup failed: ${found.message}`, {
        details: { domain: { name, lookup: 'error', status: [] } },
      });

    case 'unregistered':
      return failedProbe(targetId, timestamp, `No registration was found for ${found.name}: it may have expired and been released, or was never registered`, {
        details: { domain: { name: found.name, lookup: 'unregistered', status: [] } },
      });

    case 'registered': {
      const { record } = found;
      const reading: DomainReading = {
        name: record.name.toLowerCase(),
        status: record.status,
        ...(record.registrar ? { registrar: record.registrar } : {}),
        ...(record.registeredAt !== undefined ? { registeredAt: record.registeredAt } : {}),
        ...(record.expiresAt !== undefined
          ? { expiresAt: record.expiresAt, daysLeft: Math.round(((record.expiresAt - timestamp.getTime()) / DAY_MS) * 10) / 10 }
          : {}),
      };

      if (record.expiresAt !== undefined && record.expiresAt < timestamp.getTime()) {
        const ago = Math.max(1, Math.floor((timestamp.getTime() - record.expiresAt) / DAY_MS));
        return failedProbe(
          targetId,
          timestamp,
          `The domain ${reading.name} expired ${ago <= 1 ? 'today or yesterday' : `${ago} days ago`} (on ${date(record.expiresAt)})`,
          { details: { domain: reading } }
        );
      }

      const result: ProbeResult = { targetId, timestamp, latency: null, packetLoss: 0, jitter: null, success: true, details: { domain: reading } };
      logReading(result, `[Domain] ${name}: registered${reading.daysLeft !== undefined ? `, ${reading.daysLeft} days left` : ''}`);
      return result;
    }
  }
}
