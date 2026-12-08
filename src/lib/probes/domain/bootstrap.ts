import { isLocalHost } from '../host';

/**
 * IANA's list of who answers RDAP for each top-level domain
 * (https://data.iana.org/rdap/dns.json), read into a lookup from a TLD to the
 * address of its server.
 *
 * The list is data from another site, so what is taken from it is checked:
 * only https, and only a server with a name on the internet. A TLD with no
 * entry has no RDAP service, and cannot be looked up.
 */

export const BOOTSTRAP_URL = 'https://data.iana.org/rdap/dns.json';

export type RdapServers = Map<string, string>;

/** The address of an RDAP server, as a base to add `domain/<name>` to, or null if it is not one to ask. */
export function serverBase(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  // An entry that offers http only has https too, as RFC 7484 asks clients to prefer.
  if (url.protocol === 'http:') url.protocol = 'https:';
  if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash) return null;
  if (url.port && url.port !== '443') return null;
  // By name, and never one that only means something on a private network.
  if (/^[\d.]+$/.test(url.hostname) || url.hostname.includes(':') || isLocalHost(url.hostname)) return null;
  return url.href.endsWith('/') ? url.href : `${url.href}/`;
}

/** The TLDs of the file and where each is answered for, or null if it is not a bootstrap file. */
export function readBootstrap(raw: unknown): RdapServers | null {
  const services = (raw as { services?: unknown } | null)?.services;
  if (!Array.isArray(services)) return null;

  const servers: RdapServers = new Map();
  for (const service of services) {
    if (!Array.isArray(service) || !Array.isArray(service[0]) || !Array.isArray(service[1])) continue;
    // The https address if there is one, otherwise the first that is usable.
    const urls: unknown[] = service[1];
    const base = [...urls.filter(url => typeof url === 'string' && url.startsWith('https:')), ...urls].map(serverBase).find(found => found !== null);
    if (!base) continue;
    for (const tld of service[0]) if (typeof tld === 'string' && tld) servers.set(tld.toLowerCase(), base);
  }
  return servers.size > 0 ? servers : null;
}

/** The server for a name, by its longest suffix that has one ("co.uk" before "uk"). */
export function serverFor(name: string, servers: RdapServers): { suffix: string; base: string } | null {
  const labels = name.toLowerCase().split('.').filter(Boolean);
  for (let from = 1; from < labels.length; from++) {
    const suffix = labels.slice(from).join('.');
    const base = servers.get(suffix);
    if (base) return { suffix, base };
  }
  return null;
}
