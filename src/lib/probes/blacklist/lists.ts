/**
 * The public blocklists a blacklist monitor asks.
 *
 * Each is a DNS zone: an address is looked up as its octets reversed in front
 * of the zone (192.0.2.1 under zen.example is 1.2.0.192.zen.example), a domain
 * as itself in front of it, and an answer in 127.0.0.0/8 means "listed". Only
 * free lists are here. Pure, with no Node imports: the add-monitor dialog
 * shows them.
 *
 * Microsoft has no blocklist in DNS. Its three entries (source `snds`) are read
 * from the feeds of the account that owns the addresses at Microsoft's Smart
 * Network Data Services instead, and are only asked once a key for it is set.
 */

export type BlacklistKind = 'ip' | 'domain'

export interface BlacklistList {
  /** Kept in a monitor's settings, so it never changes. */
  id: string
  name: string
  zone: string
  /** What the list is about: addresses, or domain names. */
  kind: BlacklistKind
  /** Whether it can be asked about an IPv6 address. */
  ipv6: boolean
  /** Where to look an entry up and ask for it to be removed. */
  url: string
  /** Asked unless the monitor says otherwise. Lists of whole networks, and ones that list for narrow reasons, are not. */
  defaultOn: boolean
  /** Spamhaus: the name its own zone has when asked with a DQS key. */
  dqs?: 'zen' | 'dbl'
  /** Answers that are the list refusing the question, not an entry (all of 127.255.255.0/24 is that on every list). */
  refusals?: string[]
  /** Where the answer comes from: a DNS zone (the usual), or Microsoft's SNDS feeds, which need a key. */
  source?: 'dns' | 'snds'
}

/** The lists of Microsoft's Smart Network Data Services, which are not in DNS. */
export const isSndsList = (list: Pick<BlacklistList, 'source'>): boolean => list.source === 'snds'

const ip = (id: string, name: string, zone: string, url: string, options: Partial<BlacklistList> = {}): BlacklistList =>
  ({ id, name, zone, kind: 'ip', ipv6: false, url, defaultOn: true, ...options })

const domain = (id: string, name: string, zone: string, url: string, options: Partial<BlacklistList> = {}): BlacklistList =>
  ({ id, name, zone, kind: 'domain', ipv6: false, url, defaultOn: true, ...options })

export const BLACKLISTS: readonly BlacklistList[] = [
  ip('zen', 'Spamhaus ZEN', 'zen.spamhaus.org', 'https://check.spamhaus.org/', { ipv6: true, dqs: 'zen' }),
  ip('barracuda', 'Barracuda', 'b.barracudacentral.org', 'https://www.barracudacentral.org/lookups'),
  ip('spamcop', 'SpamCop', 'bl.spamcop.net', 'https://www.spamcop.net/bl.shtml'),
  ip('psbl', 'Passive Spam Block List', 'psbl.surriel.com', 'https://psbl.org/'),
  ip('mailspike-bl', 'Mailspike BL', 'bl.mailspike.net', 'https://www.mailspike.org/iprep/', { ipv6: true }),
  ip('mailspike-z', 'Mailspike Z', 'z.mailspike.net', 'https://www.mailspike.org/iprep/', { ipv6: true }),
  ip('uceprotect-1', 'UCEPROTECT level 1', 'dnsbl-1.uceprotect.net', 'https://www.uceprotect.net/en/rblcheck.php', { ipv6: true }),
  ip('uceprotect-2', 'UCEPROTECT level 2', 'dnsbl-2.uceprotect.net', 'https://www.uceprotect.net/en/rblcheck.php', { ipv6: true, defaultOn: false }),
  ip('uceprotect-3', 'UCEPROTECT level 3', 'dnsbl-3.uceprotect.net', 'https://www.uceprotect.net/en/rblcheck.php', { ipv6: true, defaultOn: false }),
  ip('s5h', 'S5H', 'all.s5h.net', 'https://www.usenix.org.uk/content/rbl.html', { ipv6: true }),
  ip('spamrats', 'SpamRATS', 'all.spamrats.com', 'https://www.spamrats.com/lookup.php', { ipv6: true }),
  ip('spameatingmonkey', 'Spam Eating Monkey', 'bl.spameatingmonkey.net', 'https://spameatingmonkey.com/services', { ipv6: true }),
  ip('spameatingmonkey-backscatter', 'Spam Eating Monkey backscatter', 'backscatter.spameatingmonkey.net', 'https://spameatingmonkey.com/services', { defaultOn: false }),
  ip('dronebl', 'DroneBL', 'dnsbl.dronebl.org', 'https://dronebl.org/lookup', { ipv6: true }),
  ip('drmx', 'DRMX', 'bl.drmx.org', 'https://www.drmx.org/'),
  ip('nosolicitado', 'NoSolicitado', 'bl.nosolicitado.org', 'https://www.nosolicitado.org/'),
  ip('scientificspam', 'Scientific Spam', 'bl.scientificspam.net', 'https://www.scientificspam.net/'),
  ip('suomispam', 'Suomispam', 'bl.suomispam.net', 'https://suomispam.net/'),
  ip('junkemailfilter', 'Junk Email Filter', 'black.junkemailfilter.com', 'https://www.junkemailfilter.com/spam/'),
  ip('justspam', 'JustSpam', 'dnsbl.justspam.org', 'https://www.justspam.org/'),
  ip('kempt', 'Kempt', 'dnsbl.kempt.net', 'https://kempt.net/'),
  ip('spfbl', 'SPFBL', 'dnsbl.spfbl.net', 'https://spfbl.net/en/', { ipv6: true }),
  ip('zapbl', 'ZapBL', 'dnsbl.zapbl.net', 'https://www.zapbl.net/'),
  ip('swinog', 'SWINOG', 'dnsrbl.swinog.ch', 'https://antispam.mailhubs.ch/'),
  ip('interserver', 'InterServer', 'rbl.interserver.net', 'https://sshcheck.com/'),
  ip('anonmails', 'Anonmails', 'spam.dnsbl.anonmails.de', 'https://www.anonmails.de/'),
  ip('imp', 'IMP Spam', 'spamrbl.imp.ch', 'https://antispam.mailhubs.ch/'),
  ip('fabel', 'Fabel spamsources', 'spamsources.fabel.dk', 'http://www.fabel.dk/'),
  ip('abuse-ro', 'abuse.ro', 'rbl.abuse.ro', 'https://abuse.ro/'),
  ip('gbudb', 'GBUdb Truncate', 'truncate.gbudb.net', 'https://www.gbudb.com/truncate/index.jsp'),
  ip('blockedservers', 'BlockedServers', 'rbl.blockedservers.com', 'https://blockedservers.com/'),
  ip('torexit', 'Tor exit nodes (dan.me.uk)', 'torexit.dan.me.uk', 'https://www.dan.me.uk/dnsbl', { defaultOn: false }),
  ip('fusionzero', '0spam', '0spam.fusionzero.com', 'https://0spam.fusionzero.com/'),
  ip('cart00ney', 'Cart00ney', 'cart00ney.surriel.com', 'https://psbl.org/', { defaultOn: false }),
  ip('jippg', 'JIPPG mail abuse', 'mail-abuse.blacklist.jippg.org', 'https://blacklist.jippg.org/'),

  ip('snds-blocked', 'Microsoft SNDS Blocklist', 'snds:blocked', 'https://sender.office.com/', { source: 'snds' }),
  ip('snds-red', 'Microsoft SNDS Red', 'snds:red', 'https://sender.office.com/', { source: 'snds' }),
  ip('snds-yellow', 'Microsoft SNDS Yellow', 'snds:yellow', 'https://sendersupport.olc.protection.outlook.com/snds/', { source: 'snds' }),

  domain('dbl', 'Spamhaus DBL', 'dbl.spamhaus.org', 'https://check.spamhaus.org/', { dqs: 'dbl', refusals: ['127.0.1.255'] }),
  domain('surbl', 'SURBL', 'multi.surbl.org', 'https://surbl.org/surbl-analysis'),
  domain('uribl-black', 'URIBL black', 'black.uribl.com', 'https://uribl.com/', { refusals: ['127.0.0.1'] }),
  domain('uribl-red', 'URIBL red', 'red.uribl.com', 'https://uribl.com/', { defaultOn: false, refusals: ['127.0.0.1'] }),
  domain('sem-uribl', 'Spam Eating Monkey URIBL', 'uribl.spameatingmonkey.net', 'https://spameatingmonkey.com/services'),
  domain('suomispam-dbl', 'Suomispam DBL', 'dbl.suomispam.net', 'https://suomispam.net/'),
  domain('zapbl-rhs', 'ZapBL domains', 'rhsbl.zapbl.net', 'https://www.zapbl.net/'),
  domain('abuse-ro-uribl', 'abuse.ro URIBL', 'uribl.abuse.ro', 'https://abuse.ro/'),
  domain('swinog-uribl', 'SWINOG URIBL', 'uribl.swinog.ch', 'https://antispam.mailhubs.ch/'),
  domain('spamlookup', 'SpamLookup', 'bsb.spamlookup.net', 'https://spamlookup.net/'),
  domain('fusionzero-url', '0spam URL', '0spamurl.fusionzero.com', 'https://0spam.fusionzero.com/'),
  domain('fmb', 'FMB NSBL', 'nsbl.fmb.la', 'https://fmb.la/'),
  domain('scientificspam-rhs', 'Scientific Spam domains', 'rhsbl.scientificspam.net', 'https://www.scientificspam.net/'),
  domain('spfbl-domain', 'SPFBL domains', 'dnsbl.spfbl.net', 'https://spfbl.net/en/'),
]

const BY_ID = new Map(BLACKLISTS.map(list => [list.id, list]))

export function blacklistById(id: string): BlacklistList | undefined {
  return BY_ID.get(id)
}

export function isBlacklistId(id: unknown): id is string {
  return typeof id === 'string' && BY_ID.has(id)
}

/** The ids of the lists that are asked unless a monitor says otherwise. */
export const DEFAULT_BLACKLIST_IDS: readonly string[] = BLACKLISTS.filter(list => list.defaultOn).map(list => list.id)

/** The lists a monitor asks: the ones it names, or the usual ones. Only those of the kind of thing it watches. */
export function listsFor(kind: BlacklistKind, chosen?: readonly string[]): BlacklistList[] {
  const ids = new Set(chosen ?? DEFAULT_BLACKLIST_IDS)
  return BLACKLISTS.filter(list => list.kind === kind && ids.has(list.id))
}

/** Whether a choice of ids is the usual one, so it is not worth keeping in a monitor's settings. */
export function isDefaultChoice(kind: BlacklistKind, ids: readonly string[]): boolean {
  const wanted = listsFor(kind).map(list => list.id)
  const chosen = listsFor(kind, ids).map(list => list.id)
  return chosen.length === wanted.length && chosen.every(id => wanted.includes(id))
}

/** Spamhaus's zone as asked with a DQS key. */
export function zoneFor(list: BlacklistList, dqsKey?: string): string {
  return list.dqs && dqsKey ? `${dqsKey}.${list.dqs}.dq.spamhaus.net` : list.zone
}

const ZEN: Record<string, string> = {
  '127.0.0.2': 'Spamhaus SBL: a source of spam',
  '127.0.0.3': 'Spamhaus SBL CSS: a source of spam of its own',
  '127.0.0.4': 'Exploited machine (XBL)',
  '127.0.0.5': 'Exploited machine (XBL)',
  '127.0.0.6': 'Exploited machine (XBL)',
  '127.0.0.7': 'Exploited machine (XBL)',
  '127.0.0.9': 'Spamhaus DROP: hijacked network',
  '127.0.0.10': 'Spamhaus PBL: not meant to send mail directly (set by its ISP)',
  '127.0.0.11': 'Spamhaus PBL: not meant to send mail directly (set by Spamhaus)',
}

const DBL: Record<string, string> = {
  '127.0.1.2': 'Spam domain',
  '127.0.1.4': 'Phishing domain',
  '127.0.1.5': 'Malware domain',
  '127.0.1.6': 'Botnet command and control domain',
  '127.0.1.102': 'Abused legitimate domain: spam',
  '127.0.1.103': 'Abused legitimate domain: redirector',
  '127.0.1.104': 'Abused legitimate domain: phishing',
  '127.0.1.105': 'Abused legitimate domain: malware',
  '127.0.1.106': 'Abused legitimate domain: botnet command and control',
}

/** SURBL's answer is a sum of the lists it is on, each a bit of the last number. */
const SURBL_BITS: [number, string][] = [[8, 'Phishing'], [16, 'Malware'], [64, 'Abuse'], [128, 'Cracked or hacked site']]

const URIBL_BITS: [number, string][] = [[2, 'Black list'], [4, 'Grey list'], [8, 'Red list']]

const bits = (code: string, table: [number, string][]): string[] => {
  const value = Number(code.split('.')[3])
  return table.filter(([bit]) => (value & bit) !== 0).map(([, text]) => text)
}

/** What the codes a list answered mean, for the lists that say. */
export function meaningOf(list: BlacklistList, codes: readonly string[]): string[] {
  const found = new Set<string>()
  for (const code of codes) {
    const known =
      list.id === 'zen' ? [ZEN[code]]
      : list.id === 'dbl' ? [DBL[code]]
      : list.id === 'surbl' ? bits(code, SURBL_BITS)
      : list.id.startsWith('uribl-') ? bits(code, URIBL_BITS)
      : []
    for (const text of known) if (text) found.add(text)
  }
  return [...found]
}
