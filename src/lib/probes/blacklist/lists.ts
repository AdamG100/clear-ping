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
  /** A list that answers with more than listings (HostKarma also says "whitelisted"): only these codes mean listed. */
  listedCodes?: string[]
  /** Where the answer comes from: a DNS zone (the usual), or Microsoft's SNDS feeds, which need a key. */
  source?: 'dns' | 'snds'
}

/** The lists of Microsoft's Smart Network Data Services, which are not in DNS. */
export const isSndsList = (list: Pick<BlacklistList, 'source'>): boolean => list.source === 'snds'

/** The key a list is asked with, named for people ("Microsoft SNDS"), or null for a list that needs none. */
export const keyNeededBy = (list: Pick<BlacklistList, 'source'>): string | null => (isSndsList(list) ? 'Microsoft SNDS' : null)

/** What a list says while it has no key: shown as not answering, never as listed or clean. */
export const needsKeyWhy = (list: Pick<BlacklistList, 'source'>): string => `Needs a ${keyNeededBy(list)} key`

const ip = (id: string, name: string, zone: string, url: string, options: Partial<BlacklistList> = {}): BlacklistList =>
  ({ id, name, zone, kind: 'ip', ipv6: false, url, defaultOn: true, ...options })

const domain = (id: string, name: string, zone: string, url: string, options: Partial<BlacklistList> = {}): BlacklistList =>
  ({ id, name, zone, kind: 'domain', ipv6: false, url, defaultOn: true, ...options })

const SPAMHAUS = 'https://check.spamhaus.org/results/'
const BARRACUDA = 'http://www.barracudacentral.org/rbl/removal-request/'
const PSBL = 'http://psbl.org/listing?list=PSBL+list+query'
const UCEPROTECT = 'http://www.uceprotect.net/en/rblcheck.php'
const SPAMRATS = 'http://www.spamrats.com/lookup.php'
const SEM = 'https://spameatingmonkey.com/lookup/'
const NOSOLICITADO = 'http://www.nosolicitado.org/query.xba'
const BLOCKEDSERVERS = 'https://www.blockedservers.com/blocked/ipv4/'
const JUNKEMAILFILTER = 'http://ipadmin.junkemailfilter.com/remove.php'
const MAILSPIKE = 'https://mailspike.io/ip_verify'
const SCIENTIFICSPAM = 'http://www.scientificspam.net/?page_id=10'
const SPFBL = 'https://matrix.spfbl.net/'
const ZAPBL = 'https://zapbl.net/lookup.php'
const SCROLLOUT = 'http://www.scrolloutf1.com/'
const ABUSE_RO = 'https://abuse.ro/#four'
const FMB_LOOKUP = 'http://bl.fmb.la/lookup/'
const POLSPAM = 'https://polspam.pl/dlst.php'
const SUOMISPAM = 'http://suomispam.net/'
const URIBL = 'http://lookup.uribl.com/'
const FUSIONZERO = 'https://0spam.org/check/'

export const BLACKLISTS: readonly BlacklistList[] = [
  ip('zen', 'Spamhaus ZEN', 'zen.spamhaus.org', SPAMHAUS, { ipv6: true, dqs: 'zen' }),
  ip('sbl', 'Spamhaus SBL', 'sbl.spamhaus.org', SPAMHAUS, { ipv6: true, defaultOn: false }),
  ip('xbl', 'Spamhaus XBL', 'xbl.spamhaus.org', SPAMHAUS, { ipv6: true, defaultOn: false }),
  ip('pbl', 'Spamhaus PBL', 'pbl.spamhaus.org', SPAMHAUS, { ipv6: true, defaultOn: false }),
  ip('barracuda', 'Barracuda', 'b.barracudacentral.org', BARRACUDA),
  ip('barracuda-bb', 'Barracuda (bb)', 'bb.barracudacentral.org', BARRACUDA, { defaultOn: false }),
  ip('spamcop', 'SpamCop', 'bl.spamcop.net', 'https://www.spamcop.net/w3m?action=checkblock'),
  ip('psbl', 'Passive Spam Block List', 'psbl.surriel.com', PSBL),
  ip('cart00ney', 'Cart00ney', 'cart00ney.surriel.com', PSBL, { defaultOn: false }),
  ip('mailspike-bl', 'Mailspike BL', 'bl.mailspike.net', MAILSPIKE, { ipv6: true }),
  ip('mailspike-z', 'Mailspike Z', 'z.mailspike.net', MAILSPIKE, { ipv6: true }),
  ip('mailspike-rep', 'Mailspike reputation', 'rep.mailspike.net', MAILSPIKE, { ipv6: true, defaultOn: false }),
  ip('uceprotect-1', 'UCEPROTECT level 1', 'dnsbl-1.uceprotect.net', UCEPROTECT, { ipv6: true }),
  ip('uceprotect-2', 'UCEPROTECT level 2', 'dnsbl-2.uceprotect.net', UCEPROTECT, { ipv6: true, defaultOn: false }),
  ip('uceprotect-3', 'UCEPROTECT level 3', 'dnsbl-3.uceprotect.net', UCEPROTECT, { ipv6: true, defaultOn: false }),
  ip('s5h', 'S5H', 'all.s5h.net', 'http://www.usenix.org.uk/content/rbl.html', { ipv6: true }),
  ip('spamrats', 'SpamRATS', 'all.spamrats.com', SPAMRATS, { ipv6: true }),
  ip('spamrats-dyna', 'SpamRATS dynamic', 'dyna.spamrats.com', SPAMRATS, { ipv6: true, defaultOn: false }),
  ip('spamrats-noptr', 'SpamRATS no reverse DNS', 'noptr.spamrats.com', SPAMRATS, { ipv6: true, defaultOn: false }),
  ip('spamrats-spam', 'SpamRATS spam', 'spam.spamrats.com', SPAMRATS, { ipv6: true, defaultOn: false }),
  ip('spameatingmonkey', 'Spam Eating Monkey', 'bl.spameatingmonkey.net', SEM, { ipv6: true }),
  ip('spameatingmonkey-backscatter', 'Spam Eating Monkey backscatter', 'backscatter.spameatingmonkey.net', SEM, { defaultOn: false }),
  ip('dronebl', 'DroneBL', 'dnsbl.dronebl.org', 'http://www.dronebl.org/lookup', { ipv6: true }),
  ip('drmx', 'DRMX', 'bl.drmx.org', 'http://www.drmx.org/index.php'),
  ip('nosolicitado', 'NoSolicitado', 'bl.nosolicitado.org', NOSOLICITADO),
  ip('nosolicitado-worst', 'NoSolicitado worst', 'bl.worst.nosolicitado.org', NOSOLICITADO, { defaultOn: false }),
  ip('polspam', 'PolSpam', 'bl.rbl.polspam.pl', POLSPAM, { defaultOn: false }),
  ip('scrolloutf1', 'ScrolloutF1', 'bl.rbl.scrolloutf1.com', SCROLLOUT),
  ip('scientificspam', 'Scientific Spam', 'bl.scientificspam.net', SCIENTIFICSPAM),
  ip('suomispam', 'Suomispam', 'bl.suomispam.net', SUOMISPAM),
  ip('junkemailfilter', 'Junk Email Filter', 'black.junkemailfilter.com', JUNKEMAILFILTER),
  ip('hostkarma', 'Junk Email Filter HostKarma', 'hostkarma.junkemailfilter.com', JUNKEMAILFILTER, { defaultOn: false, listedCodes: ['127.0.0.2'] }),
  ip('justspam', 'JustSpam', 'dnsbl.justspam.org', 'http://www.justspam.org/check-an-ip'),
  ip('kempt', 'Kempt', 'dnsbl.kempt.net', 'http://www.kempt.net/spam-policy.html#unblocking'),
  ip('spfbl', 'SPFBL', 'dnsbl.spfbl.net', SPFBL, { ipv6: true }),
  ip('tornevall', 'Tornevall', 'dnsbl.tornevall.org', 'https://www.tornevall.net/removal/'),
  ip('zapbl', 'ZapBL', 'dnsbl.zapbl.net', ZAPBL),
  ip('swinog', 'SWINOG', 'dnsrbl.swinog.ch', 'https://blacklist.imp.ch/entry.php'),
  ip('imp', 'IMP Spam', 'spamrbl.imp.ch', 'https://antispam.imp.ch/'),
  ip('fast', 'Fast.net', 'fnrbl.fast.net', 'http://www.fast.net/'),
  ip('dns-servicios', 'DNS Servicios', 'rbl.dns-servicios.com', 'http://rbl.dns-servicios.com/rbl.php'),
  ip('interserver', 'InterServer', 'rbl.interserver.net', 'https://sigs.interserver.net/ip'),
  ip('anonmails', 'Anonmails', 'spam.dnsbl.anonmails.de', 'http://www.anonmails.de/remove.php'),
  ip('pedantic', 'Pedantic', 'spam.pedantic.org', 'http://www.pedantic.org/cgi-bin/showspam'),
  ip('fabel', 'Fabel spamsources', 'spamsources.fabel.dk', 'http://www.spamsources.fabel.dk/delist'),
  ip('abuse-ro', 'abuse.ro', 'rbl.abuse.ro', ABUSE_RO),
  ip('gbudb', 'GBUdb Truncate', 'truncate.gbudb.net', 'http://www.gbudb.com/truncate/how-ips-are-removed.jsp'),
  ip('blockedservers', 'BlockedServers', 'rbl.blockedservers.com', BLOCKEDSERVERS),
  ip('blockedservers-netscan', 'BlockedServers netscan', 'netscan.rbl.blockedservers.com', BLOCKEDSERVERS, { defaultOn: false }),
  ip('blockedservers-spam', 'BlockedServers spam', 'spam.rbl.blockedservers.com', BLOCKEDSERVERS, { defaultOn: false }),
  ip('torexit', 'Tor exit nodes (dan.me.uk)', 'torexit.dan.me.uk', 'https://www.dan.me.uk/dnsbl', { defaultOn: false }),
  ip('fusionzero', '0spam', '0spam.fusionzero.com', FUSIONZERO),
  ip('jippg', 'JIPPG mail abuse', 'mail-abuse.blacklist.jippg.org', 'http://blacklist.jippg.org/cgi-local/query.cgi'),

  ip('snds-blocked', 'Microsoft SNDS Blocklist', 'snds:blocked', 'https://sender.office.com/', { source: 'snds' }),
  ip('snds-red', 'Microsoft SNDS Red', 'snds:red', 'https://sender.office.com/', { source: 'snds' }),
  ip('snds-yellow', 'Microsoft SNDS Yellow', 'snds:yellow', 'https://sendersupport.olc.protection.outlook.com/snds/', { source: 'snds' }),

  domain('dbl', 'Spamhaus DBL', 'dbl.spamhaus.org', SPAMHAUS, { dqs: 'dbl', refusals: ['127.0.1.255'] }),
  domain('surbl', 'SURBL', 'multi.surbl.org', 'http://www.surbl.org/surbl-analysis'),
  domain('uribl-black', 'URIBL black', 'black.uribl.com', URIBL, { refusals: ['127.0.0.1'] }),
  domain('uribl-red', 'URIBL red', 'red.uribl.com', URIBL, { defaultOn: false, refusals: ['127.0.0.1'] }),
  domain('sem-uribl', 'Spam Eating Monkey URIBL', 'uribl.spameatingmonkey.net', SEM),
  domain('suomispam-dbl', 'Suomispam DBL', 'dbl.suomispam.net', SUOMISPAM),
  domain('zapbl-rhs', 'ZapBL domains', 'rhsbl.zapbl.net', 'http://zapbl.net/lookup.php'),
  domain('abuse-ro-uribl', 'abuse.ro URIBL', 'uribl.abuse.ro', ABUSE_RO),
  domain('swinog-uribl', 'SWINOG URIBL', 'uribl.swinog.ch', 'http://antispam.imp.ch/05-uribl.php?lng=1'),
  domain('spamlookup', 'SpamLookup', 'bsb.spamlookup.net', 'http://bsb.spamlookup.net/lookup/'),
  domain('fusionzero-url', '0spam URL', '0spamurl.fusionzero.com', 'http://0spam.fusionzero.com/'),
  domain('fmb', 'FMB NSBL', 'nsbl.fmb.la', FMB_LOOKUP),
  domain('fmb-bl', 'FMB domains', 'bl.fmb.la', 'https://fmb.la/domain/'),
  domain('fmb-short', 'FMB short links', 'short.fmb.la', FMB_LOOKUP, { defaultOn: false }),
  domain('scientificspam-rhs', 'Scientific Spam domains', 'rhsbl.scientificspam.net', SCIENTIFICSPAM),
  domain('spfbl-domain', 'SPFBL domains', 'dnsbl.spfbl.net', SPFBL),
  domain('scrolloutf1-domain', 'ScrolloutF1 domains', 'bl.rbl.scrolloutf1.com', SCROLLOUT),
  domain('hostkarma-domain', 'Junk Email Filter HostKarma domains', 'hostkarma.junkemailfilter.com', JUNKEMAILFILTER, { defaultOn: false, listedCodes: ['127.0.0.2'] }),
  domain('polspam-domain', 'PolSpam domains', 'rhsbl.rbl.polspam.pl', POLSPAM, { defaultOn: false }),
  domain('netcore', 'Netcore', 'blacklist.netcore.co.in', 'https://ecm.netcore.co.in/cgi-bin/blacklist'),
  domain('pofon', 'Pofon', 'uribl.pofon.foobar.hu', 'http://foobar.grin.hu/rbl/pofon/feedback/index.cgi'),
  domain('pccc', 'PCCC', 'wild.pccc.com', 'https://raptor.pccc.com/raptor.cgim?template=RBL'),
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

const HOSTKARMA: Record<string, string> = {
  '127.0.0.2': 'On the black list',
  '127.0.0.3': 'On the yellow list (not trusted either way)',
  '127.0.0.4': 'On the brown list (sends spam and legitimate mail)',
}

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
      : list.id.startsWith('hostkarma') ? [HOSTKARMA[code]]
      : list.id === 'surbl' ? bits(code, SURBL_BITS)
      : list.id.startsWith('uribl-') ? bits(code, URIBL_BITS)
      : []
    for (const text of known) if (text) found.add(text)
  }
  return [...found]
}
