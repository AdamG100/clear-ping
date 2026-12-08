import { domainToASCII } from 'node:url';
import { isLocalHost, isMachineOnlyAddress, isPrivateAddress } from '../host';
import { resolveHost } from '../resolve';
import { BOOTSTRAP_URL, readBootstrap, serverFor, type RdapServers } from './bootstrap';
import { readDomainRecord, type DomainRecord } from './record';
import { EXTRA_RDAP_SERVERS } from './registries';

/** IANA's server for a name, or one ClearPing knows of for an ending the list leaves out. */
function rdapServerFor(name: string, servers: RdapServers) {
  return serverFor(name, servers) ?? serverFor(name, EXTRA_RDAP_SERVERS);
}

/**
 * Asking a registry whether a domain is registered, and until when.
 *
 * Over RDAP, the successor of WHOIS: IANA's bootstrap file says which server
 * answers for a top-level domain, and that server is asked for the domain.
 * The file changes rarely and is a hundred kilobytes, so it is kept for a day
 * (and used past that if IANA cannot be reached, which is better than not
 * knowing). A name below the registered one (www.example.com) is looked up
 * under the closest name above it that is registered.
 *
 * It asks for a few small documents from servers it was told of by a file from
 * another site and redirects from those, so each address is checked first: https,
 * a name on the internet, and one that does not resolve to this machine's own
 * network. Answers are capped in size and time.
 */

const TIMEOUT_MS = 10_000;
const MAX_BYTES = 1024 * 1024;
const MAX_REDIRECTS = 3;
const BOOTSTRAP_TTL_MS = 24 * 3600 * 1000;
/** Names tried for one domain: itself, and up to three names above it. */
const MAX_CANDIDATES = 4;

export type Lookup =
  | { state: 'registered'; record: DomainRecord }
  | { state: 'unregistered'; name: string }
  /** The registry of its top-level domain does not answer RDAP, so it cannot be looked up. */
  | { state: 'unsupported'; suffix: string }
  /** Asked, and could not be answered: nothing is known of the domain. */
  | { state: 'error'; message: string };

export interface LookupEnvironment {
  fetchImpl?: typeof fetch;
  now?: () => number;
  /** Tests say the address is fine; a real lookup resolves the name and refuses a private one. */
  checkAddress?: (hostname: string) => Promise<string | null>;
}

let cached: { servers: RdapServers; at: number } | null = null;

/** Forget the bootstrap file, so the next lookup fetches it again. For tests. */
export function forgetBootstrap(): void {
  cached = null;
}

/** Why an address is not one to ask, or null. By name first, then by what the name resolves to. */
async function addressProblem(hostname: string): Promise<string | null> {
  if (isLocalHost(hostname) || isMachineOnlyAddress(hostname)) return `${hostname} is not a server on the internet`;
  const resolved = await resolveHost(hostname);
  if (!resolved.ok) return `${hostname}: ${resolved.error}`;
  if (resolved.addresses.some(address => isPrivateAddress(address) || isMachineOnlyAddress(address))) {
    return `${hostname} resolves to a private address, which ClearPing does not make requests to`;
  }
  return null;
}

/** Read a body to its end, up to the cap. */
async function readCapped(response: Response): Promise<string> {
  const reader = response.body?.getReader();
  if (!reader) return '';
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > MAX_BYTES) {
      await reader.cancel();
      throw new Error('The answer was too large');
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks).toString('utf8');
}

type Fetched = { status: number; body: string } | { error: string };

/** One GET, following up to three redirects, each checked as the first was. */
async function get(url: string, environment: LookupEnvironment): Promise<Fetched> {
  const fetchImpl = environment.fetchImpl ?? fetch;
  const check = environment.checkAddress ?? addressProblem;
  let target = url;
  for (let hops = 0; hops <= MAX_REDIRECTS; hops++) {
    let parsed: URL;
    try {
      parsed = new URL(target);
    } catch {
      return { error: 'A registry sent an address that is not one' };
    }
    if (parsed.protocol !== 'https:' || parsed.username || parsed.password || (parsed.port && parsed.port !== '443')) {
      return { error: `A registry sent an address that is not https: ${parsed.protocol}//${parsed.hostname}` };
    }
    const problem = await check(parsed.hostname);
    if (problem) return { error: problem };

    try {
      const response = await fetchImpl(parsed.href, {
        redirect: 'manual',
        headers: { Accept: 'application/rdap+json, application/json', 'User-Agent': 'ClearPing' },
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      if (response.status >= 300 && response.status < 400) {
        const next = response.headers.get('location');
        if (!next) return { error: 'A registry redirected without saying where' };
        target = new URL(next, parsed).href;
        await response.body?.cancel();
        continue;
      }
      return { status: response.status, body: response.status === 404 ? '' : await readCapped(response) };
    } catch (error) {
      const timedOut = error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError');
      return { error: timedOut ? `${parsed.hostname} did not answer in ${TIMEOUT_MS / 1000}s` : `${parsed.hostname}: ${error instanceof Error ? error.message : 'the request failed'}` };
    }
  }
  return { error: 'A registry redirected too many times' };
}

async function bootstrap(environment: LookupEnvironment): Promise<{ servers: RdapServers } | { error: string }> {
  const now = (environment.now ?? Date.now)();
  if (cached && now - cached.at < BOOTSTRAP_TTL_MS) return { servers: cached.servers };

  const fetched = await get(BOOTSTRAP_URL, environment);
  if ('status' in fetched && fetched.status === 200) {
    try {
      const servers = readBootstrap(JSON.parse(fetched.body));
      if (servers) {
        cached = { servers, at: now };
        return { servers };
      }
    } catch {
      // Not the file: handled below like any other failure.
    }
  }
  // Out of date is better than not knowing.
  if (cached) return { servers: cached.servers };
  return { error: 'IANA\'s list of registry servers could not be read' };
}

/** The names to ask for, closest first: the name itself, then those above it that are still more than a top-level domain. */
export function candidatesFor(name: string): string[] {
  const labels = name.split('.');
  const found: string[] = [];
  for (let from = 0; from < labels.length - 1 && found.length < MAX_CANDIDATES; from++) found.push(labels.slice(from).join('.'));
  return found;
}

export async function lookUpDomain(host: string, environment: LookupEnvironment = {}): Promise<Lookup> {
  const name = (domainToASCII(host.trim().replace(/\.$/, '')) || '').toLowerCase();
  if (!name || !name.includes('.')) return { state: 'error', message: `${host} is not a domain name` };

  const loaded = await bootstrap(environment);
  if ('error' in loaded) return { state: 'error', message: loaded.error };

  const server = rdapServerFor(name, loaded.servers);
  if (!server) return { state: 'unsupported', suffix: name.slice(name.lastIndexOf('.') + 1) };

  const candidates = candidatesFor(name);
  for (const [index, candidate] of candidates.entries()) {
    const answered = await get(`${server.base}domain/${encodeURIComponent(candidate)}`, environment);
    if ('error' in answered) return { state: 'error', message: answered.error };
    if (answered.status === 404) continue;
    // Some registries call a name below a domain a bad request rather than not found.
    if (answered.status === 400 && index < candidates.length - 1) continue;
    if (answered.status === 429) return { state: 'error', message: 'The registry asked for fewer requests. It will be asked again later' };
    if (answered.status !== 200) return { state: 'error', message: `The registry answered ${answered.status}` };
    let record: DomainRecord | null = null;
    try {
      record = readDomainRecord(JSON.parse(answered.body), candidate);
    } catch {
      record = null;
    }
    if (!record) return { state: 'error', message: 'The registry answered with something that is not a domain' };
    return { state: 'registered', record };
  }
  return { state: 'unregistered', name };
}

/**
 * Whether the registry of a domain's top-level domain answers RDAP at all, without asking about the
 * domain: true, false, or null when IANA's list could not be had to say.
 */
export async function hasRdapService(host: string, environment: LookupEnvironment = {}): Promise<{ suffix: string; supported: boolean | null }> {
  const name = (domainToASCII(host.trim().replace(/\.$/, '')) || '').toLowerCase();
  const suffix = name.slice(name.lastIndexOf('.') + 1);
  const loaded = await bootstrap(environment);
  if ('error' in loaded) return { suffix, supported: null };
  return { suffix, supported: rdapServerFor(name, loaded.servers) !== null };
}
