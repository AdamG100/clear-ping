import type { RdapServers } from './bootstrap';

/**
 * RDAP servers for endings IANA's list leaves out, asked only when the list
 * has no server for a name. Each is a fixed https address, checked like any
 * other before it is asked.
 *
 * The .za second-level registry (co.za, org.za, net.za, web.za) runs RDAP at
 * whois.registry.net.za, though .za itself has no entry in IANA's list.
 */

const ZA_SLD = 'https://whois.registry.net.za/rdap/';

export const EXTRA_RDAP_SERVERS: RdapServers = new Map([
  ['co.za', ZA_SLD],
  ['org.za', ZA_SLD],
  ['net.za', ZA_SLD],
  ['web.za', ZA_SLD],
]);
