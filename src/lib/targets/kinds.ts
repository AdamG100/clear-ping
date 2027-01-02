import type { ProbeConfig, ProbeType } from '@/types/probe'

/**
 * The kinds of monitor offered when one is created. A kind is a way of asking
 * about something, and mostly one probe type: a website and an API are both
 * HTTP, told apart by the `api` setting.
 */
export const MONITOR_KINDS = ['website', 'api', 'cron', 'ssl', 'domain', 'blacklist', 'port', 'ping', 'dns', 'arp', 'game'] as const

export type MonitorKind = (typeof MONITOR_KINDS)[number]

export interface MonitorKindInfo {
  id: MonitorKind
  /** The name on its card. */
  title: string
  /** One line: what it tells you. */
  description: string
  /** The heading of the form it opens. */
  formTitle: string
  /** Under the heading of its form: what that kind needs. */
  subtitle: string
  probeType: ProbeType
  /** What the form starts with besides the probe type. */
  probeConfig: ProbeConfig
}

export const MONITOR_KIND_INFO: Record<MonitorKind, MonitorKindInfo> = {
  website: {
    id: 'website',
    title: 'Website',
    description: 'Is the page up, and how fast does it answer?',
    formTitle: 'Add a website monitor',
    subtitle: 'Only the address is needed. Everything else starts with a sensible default.',
    probeType: 'http',
    probeConfig: {},
  },
  api: {
    id: 'api',
    title: 'API',
    description: 'Does the endpoint answer with the status and JSON you expect?',
    formTitle: 'Add an API monitor',
    subtitle: 'The address of the endpoint is needed. Add a method, headers, a body or checks of the JSON it answers if you want them.',
    probeType: 'http',
    probeConfig: { api: true, method: 'GET' },
  },
  cron: {
    id: 'cron',
    title: 'Cron job',
    description: 'Did a scheduled job run? It calls a URL each time.',
    formTitle: 'Add a cron job monitor',
    subtitle: 'No address: ClearPing gives the job a URL to call each time it runs. Say how often it should, and how late it may be.',
    probeType: 'heartbeat',
    probeConfig: {},
  },
  ssl: {
    id: 'ssl',
    title: 'SSL certificate',
    description: 'Is the certificate valid, and how long has it got?',
    formTitle: 'Add an SSL certificate monitor',
    subtitle: 'The address of the server is needed. ClearPing checks its certificate and tells you before it runs out.',
    probeType: 'ssl',
    probeConfig: {},
  },
  domain: {
    id: 'domain',
    title: 'Domain expiry',
    description: 'Is the domain registered, and until when?',
    formTitle: 'Add a domain expiry monitor',
    subtitle: 'The domain name is needed. ClearPing looks up its registration twice a day and tells you before it runs out.',
    probeType: 'domainExpiry',
    probeConfig: {},
  },
  blacklist: {
    id: 'blacklist',
    title: 'Blacklist',
    description: 'Is an IP address, a range or a domain on a spam or abuse blocklist?',
    formTitle: 'Add a blacklist monitor',
    subtitle: 'An IP address, an IPv4 range of up to 256 addresses or a domain name is needed. ClearPing asks public blocklists every few hours and tells you when it is listed.',
    probeType: 'blacklist',
    probeConfig: {},
  },
  port: {
    id: 'port',
    title: 'Port',
    description: 'Does a service accept connections on its port?',
    formTitle: 'Add a port monitor',
    subtitle: 'The address and the port are needed. Everything else starts with a sensible default.',
    probeType: 'tcp',
    probeConfig: {},
  },
  ping: {
    id: 'ping',
    title: 'Ping',
    description: 'Does the host answer, and how much is lost on the way?',
    formTitle: 'Add a ping monitor',
    subtitle: 'Only the address is needed. Everything else starts with a sensible default.',
    probeType: 'ping',
    probeConfig: {},
  },
  dns: {
    id: 'dns',
    title: 'DNS',
    description: 'Does a resolver answer a name with the record you expect?',
    formTitle: 'Add a DNS monitor',
    subtitle: 'A DNS server to ask or a name to look up, and optionally the answer you expect.',
    probeType: 'dns',
    probeConfig: {},
  },
  arp: {
    id: 'arp',
    title: 'ARP',
    description: 'Is a device on the local network still there?',
    formTitle: 'Add an ARP monitor',
    subtitle: 'The address of a device on the same network is needed.',
    probeType: 'arp',
    probeConfig: {},
  },
  game: {
    id: 'game',
    title: 'Game server',
    description: 'Does a game server answer its query, and how fast?',
    formTitle: 'Add a game server monitor',
    subtitle: 'The address of the server is needed, and the query its game speaks.',
    probeType: 'game',
    probeConfig: {},
  },
}

export function isMonitorKind(value: unknown): value is MonitorKind {
  return typeof value === 'string' && (MONITOR_KINDS as readonly string[]).includes(value)
}

/** The kind a monitor is, for its icon: HTTP with the API setting is an API. */
export function kindOfProbe(probeType: ProbeType, probeConfig?: ProbeConfig | null): MonitorKind {
  switch (probeType) {
    case 'http': return probeConfig?.api === true ? 'api' : 'website'
    case 'heartbeat': return 'cron'
    case 'domainExpiry': return 'domain'
    case 'tcp': return 'port'
    default: return probeType
  }
}

/** Kinds told by when something runs out: a certificate's or a registration's days left matter, not a reply time. */
export function tellsExpiry(target: { probeType: ProbeType }): boolean {
  return target.probeType === 'ssl' || target.probeType === 'domainExpiry'
}

/** Kinds told by how fast they answer and what was lost: the ones a chart of response times can compare. */
export function tellsResponse(target: { probeType: ProbeType }): boolean {
  return !tellsExpiry(target) && target.probeType !== 'heartbeat' && target.probeType !== 'blacklist'
}

/**
 * Whether a monitor is a blacklist check. Those are about sending reputation,
 * not uptime or latency, so they live under Blacklists in the navigation and
 * are left out of the Monitors page, the overview and the group charts.
 */
export function isBlacklistMonitor(target: { probeType: ProbeType }): boolean {
  return target.probeType === 'blacklist'
}
