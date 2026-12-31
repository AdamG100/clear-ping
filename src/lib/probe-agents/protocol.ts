import type { ProbeIpVersion, ProbeResult, Traceroute, TracerouteHop } from '@/types/probe';
import { isIpVersion, isValidHost, normalizeHost } from '../probes/host';
import { isApiRequest, isProbeType, validateProbeConfig } from '../probes/config';
import type { ProbeTarget } from '../probes/probe';

/**
 * What a probe agent and the dashboard say to each other.
 *
 * A probe agent is a small program on another machine (a VPS abroad, a box in
 * the office) that takes readings from there when the dashboard asks. The
 * dashboard connects to it, over HTTPS with a pinned certificate and a token,
 * and it runs the very same probe code the dashboard runs locally.
 *
 * Shared by both ends, so it imports nothing either end lacks: no database,
 * no Next.js, no sign-in.
 */

/**
 * Raised when what the routes take or give changes, so each end can tell the other is out of date.
 *
 * 1: ping, ARP, TCP, game servers, web pages and DNS.
 * 2: what an API monitor sends and checks (method, headers, body, JSON checks).
 * 3: SSL certificate monitors.
 */
export const PROBE_AGENT_PROTOCOL = 3;

/**
 * The oldest protocol the dashboard still works with. A change that only adds
 * (as 2 did) leaves an agent that speaks the one before able to do everything
 * it could: what it cannot do is asked of it by name, and its readings say
 * to update it (`protocolNeededBy`), rather than every monitor it measures
 * going dark until it is.
 */
export const MIN_PROBE_AGENT_PROTOCOL = 1;

/**
 * The protocol a probe agent has to speak to take this monitor's readings as
 * they are set up. An older one would leave out what it does not know (a
 * header, a JSON check) without a word, so it is not asked at all.
 */
export function protocolNeededBy(target: Pick<ProbeTarget, 'probeType' | 'probeConfig'>): number {
  if (target.probeType === 'ssl') return 3;
  if (target.probeType === 'http' && isApiRequest(target.probeConfig)) return 2;
  return 1;
}

export const PROBE_AGENT_DEFAULT_PORT = 7380;

/**
 * The header the dashboard says its version in, which a probe agent installed
 * without Docker updates itself to (probe-agent/install.sh). An agent from
 * before it takes no notice, so it is no new protocol.
 */
export const DASHBOARD_VERSION_HEADER = 'x-clearping-version';

/** A numbered release, and nothing else: what the header may say, and what an agent takes from it. */
export function isReleaseVersion(value: unknown): value is string {
  return typeof value === 'string' && /^\d{1,5}\.\d{1,5}\.\d{1,5}$/.test(value);
}

/** Tokens look like `cpa_` and 43 characters, so one can be recognised wherever it ends up. */
export const PROBE_AGENT_TOKEN_PREFIX = 'cpa_';

/** Shorter than this is not a token the dashboard made, and too easy to guess. */
export const PROBE_AGENT_MIN_TOKEN_LENGTH = 32;

/**
 * What the example Compose file had where the token goes, before it was left
 * empty. Long enough to pass for a token, and known to anyone who has read it.
 */
const PLACEHOLDER_TOKEN = 'cpa_paste_the_token_from_clearping_here';

/** Whether a probe agent may start with this token. */
export function isUsableToken(token: string): boolean {
  return token.length >= PROBE_AGENT_MIN_TOKEN_LENGTH && token !== PLACEHOLDER_TOKEN;
}

/** Largest reply the dashboard reads. A round of readings or a trace is a few kilobytes. */
export const PROBE_AGENT_MAX_REPLY_BYTES = 1024 * 1024;

/** Largest request body a probe agent reads. A probe request is a few hundred bytes. */
export const PROBE_AGENT_MAX_BODY_BYTES = 64 * 1024;

export interface ProbeAgentInfo {
  version: string;
  protocol: number;
  hostname: string;
  platform: string;
  arch: string;
  /**
   * Whether the programs some probes run are installed there. `arping` is
   * only needed for ARP monitors, and is not said at all by a probe agent from
   * before ARP probes.
   */
  tools: { ping: boolean; traceroute: boolean; arping?: boolean };
}

export interface ProbeAgentProbeRequest {
  target: ProbeTarget;
}

export interface ProbeAgentTraceRequest {
  target: { id: string; host: string };
  ipVersion: ProbeIpVersion;
}

type Checked<T> = { ok: true; value: T } | { ok: false; error: string };

/**
 * A probe request as the probe agent receives it, checked as strictly as the
 * dashboard checks a target before storing it. The token says who is asking;
 * this makes sure what they ask for is something a probe can do.
 */
export function readProbeRequest(raw: unknown): Checked<ProbeAgentProbeRequest> {
  const target = (raw as { target?: Record<string, unknown> } | null)?.target;
  if (!target || typeof target !== 'object') return { ok: false, error: 'No target' };

  const { id, host, probeType, ipVersion } = target;
  if (typeof id !== 'string' || !id || id.length > 100) return { ok: false, error: 'Invalid target id' };
  if (typeof host !== 'string' || !isValidHost(host)) return { ok: false, error: 'Invalid host' };
  if (!isProbeType(probeType)) return { ok: false, error: 'Invalid probe type' };
  // Registries and blocklists are asked from the dashboard, and a cron job calls it: neither is a reading a probe agent takes.
  if (probeType === 'domainExpiry' || probeType === 'blacklist' || probeType === 'heartbeat') return { ok: false, error: 'Not taken from a probe agent' };
  if (ipVersion !== undefined && !isIpVersion(ipVersion)) return { ok: false, error: 'Invalid IP version' };

  const config = validateProbeConfig(probeType, host, target.probeConfig);
  if (!config.ok) return config;

  return {
    ok: true,
    value: {
      target: {
        id,
        host: normalizeHost(host),
        probeType,
        ipVersion: ipVersion ?? 'auto',
        probeConfig: config.config,
      },
    },
  };
}

export function readTraceRequest(raw: unknown): Checked<ProbeAgentTraceRequest> {
  const body = (raw ?? {}) as { target?: { id?: unknown; host?: unknown }; ipVersion?: unknown };
  const id = body.target?.id;
  const host = body.target?.host;
  if (typeof id !== 'string' || !id || id.length > 100) return { ok: false, error: 'Invalid target id' };
  if (typeof host !== 'string' || !isValidHost(host)) return { ok: false, error: 'Invalid host' };
  const ipVersion = body.ipVersion ?? 'auto';
  if (ipVersion !== 'auto' && ipVersion !== 'ipv4' && ipVersion !== 'ipv6') {
    return { ok: false, error: 'Invalid IP version' };
  }
  return { ok: true, value: { target: { id, host: normalizeHost(host) }, ipVersion } };
}

function dateOf(value: unknown): Date | null {
  const date = new Date(value as string);
  return Number.isNaN(date.getTime()) ? null : date;
}

/** The longest reason a probe agent can give for a failure. Anything longer is cut, not refused. */
const MAX_REASON_LENGTH = 1000;

/** More hops than any route has: an IP packet is dropped after 255. */
const MAX_HOPS = 255;

const isNumber = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
const isNumberOrNone = (value: unknown): boolean => value === undefined || value === null || isNumber(value);
const isTextOrNone = (value: unknown): boolean => value === undefined || value === null || (typeof value === 'string' && value.length <= 255);
const reasonIn = (value: unknown): string | undefined => (typeof value === 'string' ? value.slice(0, MAX_REASON_LENGTH) : undefined);

/** What a reading measured, each a number where it is there at all. */
const READING_NUMBERS = ['latency', 'minLatency', 'maxLatency', 'p10Latency', 'p25Latency', 'p50Latency', 'p75Latency', 'p90Latency', 'packetLoss', 'jitter'] as const;

/**
 * Results as they arrive over JSON, with their dates made dates again. Null for
 * anything that is not results. A probe agent is another machine, so what it
 * says is checked as it comes in, not taken to be what its type says.
 */
export function reviveResults(raw: unknown): ProbeResult[] | null {
  const results = (raw as { results?: unknown } | null)?.results;
  if (!Array.isArray(results) || results.length === 0 || results.length > 2) return null;

  const revived: ProbeResult[] = [];
  for (const result of results as Record<string, unknown>[]) {
    const timestamp = dateOf(result?.timestamp);
    if (!timestamp || typeof result.success !== 'boolean' || typeof result.targetId !== 'string') return null;
    if (!READING_NUMBERS.every(name => isNumberOrNone(result[name])) || !isTextOrNone(result.resolvedAddress)) return null;
    const { errorMessage, ...rest } = result;
    const reason = reasonIn(errorMessage);
    revived.push({ ...(rest as unknown as ProbeResult), timestamp, ...(reason ? { errorMessage: reason } : {}) });
  }
  return revived;
}

function reviveHop(raw: unknown): TracerouteHop | null {
  const hop = raw as Record<string, unknown> | null;
  if (!hop || typeof hop !== 'object') return null;
  const { address, hostname, rtts } = hop;
  if (!Number.isInteger(hop.hop) || !Number.isInteger(hop.sent) || !isTextOrNone(address) || !isTextOrNone(hostname)) return null;
  if (!Array.isArray(rtts) || rtts.length > 100 || !rtts.every(isNumber)) return null;
  return {
    hop: hop.hop as number,
    address: (address as string | null | undefined) ?? null,
    ...(hostname === undefined ? {} : { hostname: hostname as string | null }),
    rtts,
    sent: hop.sent as number,
  };
}

/** A trace as it arrives over JSON, or null for anything that is not one: checked hop by hop, as results are. */
export function reviveTrace(raw: unknown): Traceroute | null {
  const trace = raw as Record<string, unknown> | null;
  const timestamp = dateOf(trace?.timestamp);
  if (!trace || !timestamp || typeof trace.id !== 'string' || trace.id.length > 100) return null;
  if (typeof trace.address !== 'string' || !isTextOrNone(trace.address)) return null;
  if (!Array.isArray(trace.hops) || trace.hops.length > MAX_HOPS) return null;
  const hops = trace.hops.map(reviveHop);
  if (!hops.every(hop => hop !== null)) return null;
  const reason = reasonIn(trace.errorMessage);
  return {
    id: trace.id,
    targetId: String(trace.targetId ?? ''),
    timestamp,
    trigger: trace.trigger === 'alert' ? 'alert' : 'manual',
    address: trace.address,
    hops,
    reached: trace.reached === true,
    ...(reason ? { errorMessage: reason } : {}),
  };
}

export function isProbeAgentInfo(raw: unknown): raw is ProbeAgentInfo {
  const info = raw as Partial<ProbeAgentInfo> | null;
  return !!info && typeof info.version === 'string' && typeof info.protocol === 'number' && typeof info.hostname === 'string';
}
