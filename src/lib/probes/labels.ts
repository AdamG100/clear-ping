import type { IpVersion, ProbeConfig, ProbeType } from '@/types/probe'
import { resolverLabel } from './dns/resolvers'
import { parseBlacklistTarget } from './blacklist/address'
import { classifyHost } from './host'
import { DEFAULT_HEARTBEAT_GRACE, DEFAULT_HEARTBEAT_PERIOD, formatDuration } from '../heartbeat/timing'
import { DEFAULT_PING_PACKETS, dnsQueryNameFor, GAME_QUERY_INFO, httpUrlFor, isAddressRecord, nameRecordType } from './config'

/**
 * The words used for a target's readings, by probe type.
 *
 * Every probe fills the same three columns, but they are not measuring the
 * same thing: one times ICMP echoes, another DNS answers, another whole HTTP
 * requests. Calling a slow web server's reading "RTT" or its failed requests
 * "packet loss" describes a network path the probe never tested.
 */
/**
 * For a kind whose reading either came or did not (a cron job's call, a
 * certificate check): the loss card says it in those words, not in packets.
 */
export interface Outcomes {
  /** The two ends of the bar: what a reading with no loss was, and one with any. */
  good: string
  bad: string
  /** What the readings are, plural: "expected calls". */
  things: string
  allGood: (count: number) => string
  someBad: (bad: number, count: number) => string
  /** Under the bar, with something to count and with nothing. */
  barNote: string
  barEmpty: string
  /** The card's figure for readings that did not come back right. */
  badFigure: string
}

export interface ProbeVocabulary {
  /** Short badge text for the method. */
  method: string
  latencyTitle: string
  latencyLabel: string
  lossTitle: string
  lossLabel: string
  jitterLabel: string
  /** True where there is no variation to speak of (a domain is not timed, a job is not run by ClearPing), so the Jitter card is left out. */
  noJitter?: boolean
  /** Set where the loss card is not about packets. */
  outcomes?: Outcomes
  chartTitle: string
  /** Shown in the loss lane when nothing was lost. */
  noLoss: string
  /** What one request in a probe is called, plural. */
  unit: string
  /** One-line result for the "Probe now" toast. */
  summarize: (latencyMs: number, lossPercent: number) => string
}

const plural = (count: number, one: string, many: string) => (count === 1 ? one : many)

const callOutcomes: Outcomes = {
  good: 'On time',
  bad: 'Missed or failed',
  things: 'expected calls',
  allGood: count => plural(count, 'The one expected call came in', `All ${count.toLocaleString()} expected calls came in`),
  someBad: (bad, count) => `${bad.toLocaleString()} of ${count.toLocaleString()} expected ${plural(count, 'call', 'calls')} did not come`,
  barNote: 'Expected calls, on time and missed',
  barEmpty: 'No calls expected yet',
  badFigure: 'Missed or failed',
}

const checkOutcomes: Outcomes = {
  good: 'Passed',
  bad: 'Failed',
  things: 'checks',
  allGood: count => plural(count, 'The one check passed', `All ${count.toLocaleString()} checks passed`),
  someBad: (bad, count) => `${bad.toLocaleString()} of ${count.toLocaleString()} ${plural(count, 'check', 'checks')} failed`,
  barNote: 'Checks, passed and failed',
  barEmpty: 'No checks yet',
  badFigure: 'Failed checks',
}

const VOCABULARY: Record<ProbeType, ProbeVocabulary> = {
  ping: {
    method: 'ICMP',
    latencyTitle: 'Median RTT',
    latencyLabel: 'Median Round Trip Time',
    lossTitle: 'Packet Loss',
    lossLabel: 'Average Packet Loss',
    jitterLabel: 'Variation between consecutive packets',
    chartTitle: 'Latency & packet loss',
    noLoss: 'No packet loss in this window',
    unit: 'packets',
    summarize: (latency, loss) => `${latency}ms, ${loss}% loss`,
  },
  arp: {
    method: 'ARP',
    latencyTitle: 'Median Reply Time',
    latencyLabel: 'Median time for the device to answer an ARP request',
    lossTitle: 'Unanswered Requests',
    lossLabel: 'Average share of ARP requests left unanswered',
    jitterLabel: 'Variation between consecutive replies',
    chartTitle: 'Reply time & unanswered requests',
    noLoss: 'No unanswered requests in this window',
    unit: 'requests',
    summarize: (latency, loss) => `${latency}ms to reply, ${loss}% of requests unanswered`,
  },
  tcp: {
    method: 'TCP',
    latencyTitle: 'Median Connect Time',
    latencyLabel: 'Median time to open a TCP connection',
    lossTitle: 'Failed Connections',
    lossLabel: 'Average share of connection attempts that failed',
    jitterLabel: 'Variation between consecutive connections',
    chartTitle: 'Connect time & failed connections',
    noLoss: 'No failed connections in this window',
    unit: 'connections',
    summarize: (latency, loss) => `${latency}ms to connect, ${loss}% of attempts failed`,
  },
  game: {
    method: 'Game',
    latencyTitle: 'Median Reply Time',
    latencyLabel: 'Median time for the server to answer a query',
    lossTitle: 'Unanswered Queries',
    lossLabel: 'Average share of queries that got no reply',
    jitterLabel: 'Variation between consecutive replies',
    chartTitle: 'Reply time & unanswered queries',
    noLoss: 'No unanswered queries in this window',
    unit: 'queries',
    summarize: (latency, loss) => `${latency}ms to reply, ${loss}% of queries unanswered`,
  },
  http: {
    method: 'HTTP',
    latencyTitle: 'Median Response Time',
    latencyLabel: 'Median time to the first byte of the response',
    lossTitle: 'Failed Requests',
    lossLabel: 'Average share of requests that failed or got the wrong answer',
    jitterLabel: 'Variation between consecutive requests',
    chartTitle: 'Response time & failed requests',
    noLoss: 'No failed requests in this window',
    unit: 'requests',
    summarize: (latency, loss) => `${latency}ms to first byte, ${loss}% of requests failed`,
  },
  domainExpiry: {
    method: 'Domain',
    latencyTitle: 'Lookup',
    latencyLabel: 'Domains are not timed',
    lossTitle: 'Failed Checks',
    lossLabel: 'Average share of checks where the domain was not registered, or had run out',
    jitterLabel: 'Domains are not timed',
    noJitter: true,
    outcomes: checkOutcomes,
    chartTitle: 'Registration checks',
    noLoss: 'No failed checks in this window',
    unit: 'checks',
    summarize: (_latency, loss) => `${loss}% of checks failed`,
  },
  blacklist: {
    method: 'Blacklist',
    latencyTitle: 'Lookup',
    latencyLabel: 'Blocklists are not timed',
    lossTitle: 'Listed Checks',
    lossLabel: 'Average share of checks where it was on a blocklist',
    jitterLabel: 'Blocklists are not timed',
    noJitter: true,
    outcomes: checkOutcomes,
    chartTitle: 'Blocklist checks',
    noLoss: 'No listed checks in this window',
    unit: 'checks',
    summarize: (_latency, loss) => `${loss}% of checks found it listed`,
  },
  ssl: {
    method: 'SSL',
    latencyTitle: 'Median Handshake Time',
    latencyLabel: 'Median time to complete the TLS handshake',
    lossTitle: 'Failed Checks',
    lossLabel: 'Average share of checks where the certificate was bad or could not be read',
    jitterLabel: 'Variation between consecutive handshakes',
    noJitter: true,
    outcomes: checkOutcomes,
    chartTitle: 'Handshake time & failed checks',
    noLoss: 'No failed checks in this window',
    unit: 'checks',
    summarize: (latency, loss) => `${latency}ms handshake, ${loss}% of checks failed`,
  },
  heartbeat: {
    method: 'Cron',
    latencyTitle: 'Run length',
    latencyLabel: 'Time from the job saying it started to saying it finished',
    lossTitle: 'Missed runs',
    lossLabel: 'Average share of expected runs that never reported in, or reported a failure',
    jitterLabel: 'Variation between runs',
    noJitter: true,
    outcomes: callOutcomes,
    chartTitle: 'Runs',
    noLoss: 'No missed runs in this window',
    unit: 'runs',
    summarize: (_latency, loss) => `${loss}% of runs missed`,
  },
  dns: {
    method: 'DNS',
    latencyTitle: 'Median Query Time',
    latencyLabel: 'Median time for a DNS query to be answered',
    lossTitle: 'Failed Queries',
    lossLabel: 'Average share of queries left unanswered',
    jitterLabel: 'Variation between consecutive queries',
    chartTitle: 'Query time & failed queries',
    noLoss: 'No failed queries in this window',
    unit: 'queries',
    summarize: (latency, loss) => `${latency}ms query time, ${loss}% of queries unanswered`,
  },
}

export function probeVocabulary(probeType: ProbeType): ProbeVocabulary {
  return VOCABULARY[probeType]
}

const FAMILY_NAME: Record<'ipv4' | 'ipv6', string> = {
  ipv4: 'IPv4 address (A record)',
  ipv6: 'IPv6 address (AAAA record)',
}

/** What pinning a named target to a family, or to both, adds to its probe. */
function familyNote(ipVersion: IpVersion): string {
  switch (ipVersion) {
    case 'ipv4':
      return ' Over IPv4 only.'
    case 'ipv6':
      return ' Over IPv6 only.'
    case 'both':
      return ' Run over IPv4 and over IPv6 each time, and charted as two lines.'
    default:
      return ''
  }
}

/**
 * A sentence saying what will actually be measured for this address, probe and
 * settings — the difference between the target kinds, spelled out where the
 * choice is made. Empty until the address is something probeable.
 */
const BLACKLIST_NOTE = (host: string) =>
  `Asks public blocklists (DNSBL and URIBL) over DNS whether ${host} is listed on any, every few hours whatever the interval. Down, and names the lists, if it is on any. Keeps where it is listed, with the codes and reasons, and the lists that could not be asked. Spamhaus refuses public resolvers, which a DQS key or a resolver of your own fixes.`

export function describeProbe(
  host: string,
  probeType: ProbeType,
  ipVersion: IpVersion = 'auto',
  config: ProbeConfig = {}
): string {
  // Its address may be a range, which is not a host as the others are.
  if (probeType === 'blacklist') return parseBlacklistTarget(host).ok ? BLACKLIST_NOTE(host) : ''

  const kind = classifyHost(host)
  if (kind === 'invalid') return ''

  const isName = kind === 'hostname'
  // An address is its own family; only a name leaves the choice open.
  const family = isName ? familyNote(ipVersion) : ''

  switch (probeType) {
    case 'ping': {
      // Said every time: it is why loss moves in the steps it does.
      const packets = config.packets ?? DEFAULT_PING_PACKETS
      const step = 100 / packets
      const counted = ` ${packets} packets a probe, so loss is read in steps of ${Number.isInteger(step) ? step : step.toFixed(1)}%.`
      if (!isName) return `Pings this ${kind === 'ipv6' ? 'IPv6' : 'IPv4'} address directly.${counted}`
      if (ipVersion === 'both') {
        return `Resolves the name before every probe, then pings its IPv4 and its IPv6 address separately. Charted as two lines, so one family failing shows beside the other.${counted}`
      }
      return ipVersion === 'auto'
        ? `Resolves the name before every probe, then pings the address the system prefers.${counted}`
        : `Resolves the name's ${FAMILY_NAME[ipVersion]} before every probe, then pings it.${counted}`
    }

    case 'arp': {
      const packets = config.packets ?? DEFAULT_PING_PACKETS
      const step = 100 / packets
      const counted = ` ${packets} requests a probe, so loss is read in steps of ${Number.isInteger(step) ? step : step.toFixed(1)}%.`
      const asks = isName ? 'Resolves the name to its IPv4 address before every probe, then asks' : 'Asks'
      return `${asks} who has it over ARP and times the reply, which a device on the network sends even when it ignores ping. ` +
        `Only works from a machine on the same network, so usually from a probe agent there, and on Linux.${counted}`
    }

    case 'tcp': {
      const port = config.port ? `port ${config.port}` : 'the port below'
      return `Opens a connection to ${port} and times the handshake, then closes it. Works where ping is blocked, and fails if nothing is listening.${family}`
    }

    case 'game': {
      const query = config.gameQuery ?? 'source'
      const port = config.port ? `port ${config.port}` : 'the port below'
      if (query === 'unreachable') {
        return `Sends UDP packets to ports on the server that nothing listens on and times the "port unreachable" reply, 10 a probe, a second apart. Shows the server and the way to it are up, not the game on it. A server behind a firewall that drops these packets, such as Google Cloud's, sends no reply and cannot be measured this way.${family}`
      }
      const { sends, transport } = GAME_QUERY_INFO[query]
      const timed = query === 'minecraft'
        ? 'times its ping, as the game\'s server list does'
        : 'times the reply'
      return `Sends ${sends} to ${port} over ${transport} and ${timed}, 10 times a probe. Also reads the server's name and player count where it says them.${family}`
    }

    case 'http': {
      const wanted = config.expectedStatus ? `HTTP ${config.expectedStatus}` : 'a 2xx or 3xx response'
      const keyword = config.keyword ? ` containing "${config.keyword}"` : ''
      const certificate = (config.scheme ?? 'https') === 'https' ? ' Also tracks when the certificate expires.' : ''
      const method = config.method ?? 'GET'
      const sends = [
        config.headers?.length ? `${config.headers.length} header${config.headers.length === 1 ? '' : 's'}` : '',
        config.body ? 'a body' : '',
      ].filter(Boolean).join(' and ')
      const checks = config.jsonChecks?.length
        ? ` Every one of its ${config.jsonChecks.length === 1 ? 'JSON check' : `${config.jsonChecks.length} JSON checks`} has to hold.`
        : ''
      // Once, not three times: a POST an interval should be one record made.
      const once = method !== 'GET' && method !== 'HEAD' ? ' Sent once a probe.' : ''
      return `${method === 'GET' && !sends ? 'Requests' : `Sends a ${method} to`} ${httpUrlFor(host, config)}${sends ? ` with ${sends}` : ''} and expects ${wanted}${keyword}.${checks}${once}${certificate}${family}`
    }

    case 'domainExpiry':
      return `Asks the registry whether ${host} is registered and until when, over RDAP, twice a day whatever the interval. Down, and says why, if it is not registered or has run out. Keeps the days left and the registrar, and the "Domain expires in" alert warns before it does. A top-level domain whose registry has no RDAP service can't be looked up, which is not the same as down.`

    case 'ssl': {
      const mail = config.starttls ? ` Asks the ${config.starttls.toUpperCase()} server to start TLS first.` : ''
      return `Connects to port ${config.port ?? 443} and reads the certificate the server presents.${mail} Fails, and says why, if it is expired, not yet valid, self-signed, from an issuer that is not trusted or for another name. Tracks how many days it has left.`
    }

    case 'heartbeat':
      return `Waits for the job to call its URL. Expects it every ${formatDuration(config.period ?? DEFAULT_HEARTBEAT_PERIOD)}, and counts a run as missed once ${formatDuration(config.grace ?? DEFAULT_HEARTBEAT_GRACE)} more have passed. Nothing is sent to anything.`

    case 'dns': {
      const expected = config.expectedAnswer
        ? ` Fails unless the answer includes ${config.expectedAnswer}.`
        : ''
      if (isName && config.resolvers && config.resolvers.length > 0) {
        const through = config.resolvers.map(resolverLabel).join(', ')
        const each = config.resolvers.length > 1 ? ' Each is asked on every probe and timed by itself, so they can be told apart.' : ''
        // Which kind of address is the IP version's to say, and both of them
        // is two lookups a probe.
        const record = nameRecordType(config.recordType, ipVersion)
        const records = ipVersion === 'both' && isAddressRecord(record)
          ? 'A and the AAAA record of this name, charted as two lines'
          : `${record} record of this name`
        return `Asks ${through} for the ${records}.${each}${expected} No ping is sent.`
      }
      if (isName) {
        return `Looks this name up through the system resolver and times the answer.${expected} No ping is sent.${family}`
      }
      const record = config.recordType ?? 'A'
      const name = config.queryName || dnsQueryNameFor(host)
      return `Asks this server for the ${record} record of ${name} and times its answer.${expected} No ping is sent.`
    }
  }
}
