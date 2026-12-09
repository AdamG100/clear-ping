import type { ProbeConfig, ProbeType } from '../../src/types/probe'

/**
 * The made-up installation the guides' screenshots are taken from: its
 * monitors, probe agents, alerts and accounts.
 *
 * Nothing here is a real network. Addresses are in the documentation ranges
 * (192.0.2.0/24, 198.51.100.0/24, 203.0.113.0/24 and 2001:db8::/32), names are
 * under example.com, example.net and example.org, and the private AS numbers
 * are 64496 to 64511. Pure data, so a test can check that.
 */

/** A stretch of trouble, counted back from the end of the readings. */
export interface Trouble {
  /** How long before the newest reading it starts, in minutes. */
  startMinutesAgo: number
  /** How long it lasts, in minutes. */
  minutes: number
  /** Share of packets or requests lost while it lasts, 0 to 100. */
  loss: number
}

export interface DemoMonitor {
  key: string
  name: string
  group: string
  probeType: ProbeType
  host: string
  config: ProbeConfig
  /** Seconds between readings. */
  interval: number
  /** Where it is measured from, primary first: 'local' or a probe agent's key. */
  probes: string[]
  /** Typical latency in milliseconds from the local probe. */
  base: number
  /** How much latency varies from one packet to the next (log scale). */
  noise: number
  /** How many times slower the evening slowdown makes it, at its worst. */
  evening: number
  /** Stretches of lost packets or failed requests. */
  trouble?: Trouble[]
  /** One reading far above the rest. */
  spike?: { minutesAgo: number; ms: number }
  /** Down since this many minutes ago, and still. */
  downMinutes?: number
}

export interface DemoProbeAgent {
  key: string
  name: string
  address: string
  port: number
  exposure: 'tailnet' | 'private' | 'public'
  hostname: string
  platform: string
  online: boolean
  /** How long ago it was last heard from, in minutes. */
  lastSeenMinutesAgo: number
}

export interface DemoAlert {
  name: string
  metric: 'packetLoss' | 'latency' | 'unreachable' | 'certExpiry'
  threshold: number
  consecutiveProbes: number
  notifyUrls: string[]
  /** Keys of the monitors it is ticked for. */
  monitors: string[]
  /** Keys of the monitors it is firing for. */
  firing: string[]
}

export interface DemoAccount {
  username: string
  role: 'admin' | 'editor' | 'viewer'
}

/** Every demo account signs in with this. It guards nothing: the database is made to be thrown away. */
export const DEMO_PASSWORD = 'demo-password-2026'

export const DEMO_PROBE_AGENTS: DemoProbeAgent[] = [
  { key: 'frankfurt', name: 'Frankfurt', address: '203.0.113.21', port: 8443, exposure: 'public', hostname: 'probe-fra.example.net', platform: 'linux x64', online: true, lastSeenMinutesAgo: 0 },
  { key: 'singapore', name: 'Singapore', address: '203.0.113.22', port: 8443, exposure: 'public', hostname: 'probe-sin.example.net', platform: 'linux arm64', online: true, lastSeenMinutesAgo: 0 },
  { key: 'branch', name: 'Branch office', address: '198.51.100.201', port: 8443, exposure: 'private', hostname: 'probe-branch.example.org', platform: 'linux x64', online: false, lastSeenMinutesAgo: 185 },
]

export const DEMO_ACCOUNTS: DemoAccount[] = [
  { username: 'alex', role: 'admin' },
  { username: 'sam', role: 'editor' },
  { username: 'jo', role: 'viewer' },
  { username: 'kim', role: 'viewer' },
]

export const DEMO_MONITORS: DemoMonitor[] = [
  // Home
  {
    key: 'router', name: 'Router', group: 'Home/Network', probeType: 'ping', host: '192.0.2.1', config: {}, interval: 120, probes: ['local'],
    base: 0.9, noise: 0.18, evening: 1.3,
    trouble: [{ startMinutesAgo: 1700, minutes: 14, loss: 30 }],
  },
  {
    key: 'gateway', name: 'Upstream gateway', group: 'Home/Network', probeType: 'ping', host: '198.51.100.1', config: {}, interval: 120, probes: ['local'],
    base: 8.5, noise: 0.14, evening: 2.1,
    trouble: [{ startMinutesAgo: 1180, minutes: 26, loss: 20 }, { startMinutesAgo: 360, minutes: 10, loss: 45 }],
  },
  {
    key: 'resolver', name: 'DNS resolver', group: 'Home/Network', probeType: 'dns', host: '198.51.100.53', config: { queryName: 'example.com', recordType: 'A' }, interval: 120, probes: ['local'],
    base: 13, noise: 0.2, evening: 1.9,
  },
  {
    key: 'public-dns', name: 'Public DNS', group: 'Home/Network', probeType: 'ping', host: '203.0.113.53', config: {}, interval: 120, probes: ['local'],
    base: 15.5, noise: 0.13, evening: 2,
    trouble: [{ startMinutesAgo: 620, minutes: 8, loss: 25 }],
  },
  {
    key: 'nas', name: 'NAS', group: 'Home/Devices', probeType: 'tcp', host: '192.0.2.20', config: { port: 445 }, interval: 120, probes: ['local'],
    base: 1.6, noise: 0.25, evening: 1.2,
  },
  {
    key: 'printer', name: 'Printer', group: 'Home/Devices', probeType: 'ping', host: '192.0.2.44', config: {}, interval: 300, probes: ['local'],
    base: 4.2, noise: 0.35, evening: 1.1,
    trouble: [{ startMinutesAgo: 900, minutes: 40, loss: 10 }],
  },
  // Office
  {
    key: 'web', name: 'Web server', group: 'Office/Servers', probeType: 'http', host: 'www.example.com', config: { scheme: 'https', path: '/' }, interval: 300, probes: ['local', 'frankfurt', 'singapore'],
    base: 62, noise: 0.16, evening: 2.4,
    spike: { minutesAgo: 780, ms: 1480 },
  },
  {
    key: 'api', name: 'Orders API', group: 'Office/Servers', probeType: 'http', host: 'api.example.com', config: { scheme: 'https', path: '/v1/health', api: true, method: 'GET', expectedStatus: 200, jsonChecks: [{ path: 'status', operator: 'equals', value: 'ok' }] }, interval: 300, probes: ['local', 'frankfurt'],
    base: 94, noise: 0.18, evening: 2.2,
  },
  {
    key: 'database', name: 'Database', group: 'Office/Servers', probeType: 'tcp', host: '203.0.113.30', config: { port: 5432 }, interval: 120, probes: ['local'],
    base: 11, noise: 0.15, evening: 1.7,
  },
  {
    key: 'office-gateway', name: 'Office gateway', group: 'Office/Network', probeType: 'ping', host: '198.51.100.17', config: {}, interval: 120, probes: ['local'],
    base: 21, noise: 0.12, evening: 1.8,
    trouble: [{ startMinutesAgo: 1500, minutes: 18, loss: 15 }],
  },
  {
    key: 'vpn', name: 'Office VPN', group: 'Office/Network', probeType: 'ping', host: '198.51.100.33', config: {}, interval: 120, probes: ['local'],
    base: 27, noise: 0.14, evening: 1.8,
    downMinutes: 38,
  },
  {
    key: 'branch-gateway', name: 'Branch gateway', group: 'Office/Network', probeType: 'ping', host: '198.51.100.201', config: {}, interval: 120, probes: ['branch'],
    base: 33, noise: 0.15, evening: 1.5,
  },
  // Games
  {
    key: 'cs2', name: 'CS2 server', group: 'Game servers', probeType: 'game', host: '203.0.113.50', config: { port: 27015, gameQuery: 'source' }, interval: 120, probes: ['local'],
    base: 24, noise: 0.1, evening: 1.9,
  },
  {
    key: 'minecraft', name: 'Minecraft server', group: 'Game servers', probeType: 'game', host: '203.0.113.51', config: { port: 25565, gameQuery: 'minecraft' }, interval: 120, probes: ['local'],
    base: 31, noise: 0.12, evening: 1.6,
  },
  // Certificates, domains and jobs
  {
    key: 'ssl', name: 'www.example.com certificate', group: 'Certificates and domains', probeType: 'ssl', host: 'www.example.com', config: { port: 443 }, interval: 3600, probes: ['local'],
    base: 74, noise: 0.1, evening: 1.2,
  },
  {
    key: 'domain', name: 'example.com', group: 'Certificates and domains', probeType: 'domainExpiry', host: 'example.com', config: {}, interval: 43200, probes: ['local'],
    base: 0, noise: 0, evening: 1,
  },
  // Blacklist checks are filed under Blacklists, not in a group. 127.0.0.2 is the test entry every DNS blocklist lists.
  {
    key: 'blacklist-listed', name: 'Blocklist test entry', group: '', probeType: 'blacklist', host: '127.0.0.2', config: {}, interval: 21600, probes: ['local'],
    base: 0, noise: 0, evening: 1,
  },
  {
    key: 'blacklist-clean', name: 'Mail relay', group: '', probeType: 'blacklist', host: '192.0.2.1', config: {}, interval: 21600, probes: ['local'],
    base: 0, noise: 0, evening: 1,
  },
  {
    key: 'backup', name: 'Nightly backup', group: 'Cron jobs', probeType: 'heartbeat', host: 'cron-bk4f9a2c', config: { period: 86400, grace: 3600 }, interval: 3600, probes: ['local'],
    base: 0, noise: 0, evening: 1,
  },
  {
    key: 'sync', name: 'Hourly report sync', group: 'Cron jobs', probeType: 'heartbeat', host: 'cron-rs71d3e0', config: { period: 3600, grace: 600 }, interval: 3600, probes: ['local'],
    base: 0, noise: 0, evening: 1,
    trouble: [{ startMinutesAgo: 1110, minutes: 60, loss: 100 }],
  },
]

export const DEMO_ALERTS: DemoAlert[] = [
  {
    name: 'Anything down',
    metric: 'unreachable',
    threshold: 0,
    consecutiveProbes: 3,
    notifyUrls: ['json://alerts.example.net/clearping'],
    monitors: ['router', 'gateway', 'database', 'office-gateway', 'vpn', 'cs2', 'minecraft'],
    firing: ['vpn'],
  },
  {
    name: 'Packet loss at home',
    metric: 'packetLoss',
    threshold: 10,
    consecutiveProbes: 3,
    notifyUrls: ['mailto://alerts@example.net'],
    monitors: ['router', 'gateway', 'printer'],
    firing: [],
  },
  {
    name: 'Slow API',
    metric: 'latency',
    threshold: 400,
    consecutiveProbes: 3,
    notifyUrls: ['json://alerts.example.net/clearping'],
    monitors: ['api', 'web'],
    firing: [],
  },
]
