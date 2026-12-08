import net from 'net';
import tls from 'tls';
import type { ProbeConfig, ProbeDetails, ProbeIpVersion, ProbeResult } from '@/types/probe';
import { classifyHost, isMachineOnlyAddress, normalizeHost, type AddressFamily } from './host';
import { certificateProblem, readCertificate, type PeerCertificateLike } from './ssl/certificate';
import { failedProbe, elapsedSince, summarizeProbe } from './result';
import { resolveHost } from './resolve';
import { startTls, StartTlsError, type LineTalk, type StartTlsProtocol } from './ssl/starttls';
import { logReading } from './log';

/**
 * SSL certificate probe.
 *
 * Connects to a port, finishes the TLS handshake (after STARTTLS, for a mail
 * server that begins in the clear) and judges the certificate the server
 * presents. It reads the certificate and does not send a request, so it says
 * nothing about the service behind it: only whether what the server presents
 * is one a visitor would trust, and for how much longer.
 *
 * The reading is up while the certificate is valid for the name asked for
 * (trusted issuer, not expired, matching the name), and down with the reason
 * when it is not: expired, not yet valid, self-signed, from an issuer that is
 * not trusted or for another name. Days left, the issuer and the subject are
 * kept with it, and the expiry feeds the "certificate expires in" alert.
 *
 * Trust is Node's own list of authorities, the same on the dashboard and on a
 * probe agent of the same version, and not the machine's.
 */

export interface SslOptions {
  port: number;
  starttls?: StartTlsProtocol;
  ipVersion?: ProbeIpVersion;
  /** Total time allowed, in milliseconds. */
  timeout?: number;
}

/** What tests change: who is trusted, where the name leads, and what the time is. */
export interface SslEnvironment {
  ca?: string;
  connectTo?: { address: string; family: AddressFamily };
  now?: number;
}

const TIMEOUT_MS = 10_000;

type Handshake =
  | { ok: true; ms: number; peer: PeerCertificateLike; authorizationError: string | null; protocol: string | null }
  | { ok: false; error: string };

const REASONS: Record<string, string> = {
  ECONNREFUSED: 'Connection refused (nothing is listening on the port)',
  ETIMEDOUT: 'Connection timed out',
  EHOSTUNREACH: 'Host unreachable',
  ENETUNREACH: 'Network unreachable',
  ECONNRESET: 'Connection reset',
};

/** A line at a time from a plain socket, for the words of STARTTLS. */
function talkOver(socket: net.Socket, deadline: number): LineTalk & { release(): void } {
  let buffer = '';
  const waiting: Array<{ resolve: (line: string) => void; reject: (error: Error) => void }> = [];
  const lines: string[] = [];
  let ended: Error | null = null;

  const pump = () => {
    while (lines.length > 0 && waiting.length > 0) waiting.shift()!.resolve(lines.shift()!);
    if (ended) while (waiting.length > 0) waiting.shift()!.reject(ended);
  };
  const onData = (chunk: Buffer) => {
    buffer += chunk.toString('latin1');
    if (buffer.length > 64 * 1024) {
      ended = new StartTlsError('The server sent far more than a greeting');
    } else {
      let at: number;
      while ((at = buffer.indexOf('\n')) >= 0) {
        lines.push(buffer.slice(0, at).replace(/\r$/, ''));
        buffer = buffer.slice(at + 1);
      }
    }
    pump();
  };
  const onEnd = () => { ended ??= new StartTlsError('The server closed the connection'); pump(); };
  const onError = (error: Error) => { ended ??= error; pump(); };
  socket.on('data', onData);
  socket.on('end', onEnd);
  socket.on('close', onEnd);
  socket.on('error', onError);

  return {
    read: () =>
      new Promise<string>((resolve, reject) => {
        const timer = setTimeout(() => reject(new StartTlsError('The server did not answer')), Math.max(100, deadline - Date.now()));
        waiting.push({ resolve: line => { clearTimeout(timer); resolve(line); }, reject: error => { clearTimeout(timer); reject(error); } });
        pump();
      }),
    write: line => new Promise<void>((resolve, reject) => socket.write(`${line}\r\n`, error => (error ? reject(error) : resolve()))),
    release: () => {
      socket.off('data', onData);
      socket.off('end', onEnd);
      socket.off('close', onEnd);
      socket.off('error', onError);
    },
  };
}

function handshake(
  address: string,
  family: AddressFamily,
  port: number,
  servername: string | undefined,
  starttls: StartTlsProtocol | undefined,
  timeoutMs: number,
  ca: string | undefined
): Promise<Handshake> {
  return new Promise(resolve => {
    const startedAt = performance.now();
    const deadline = Date.now() + timeoutMs;
    let socket: net.Socket | tls.TLSSocket | null = null;
    let done = false;

    const finish = (outcome: Handshake) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      socket?.removeAllListeners();
      // A late error after destroy must not surface as an unhandled exception.
      socket?.on('error', () => {});
      socket?.destroy();
      resolve(outcome);
    };
    const fail = (error: NodeJS.ErrnoException | Error) =>
      finish({ ok: false, error: error instanceof StartTlsError ? error.message : REASONS[(error as NodeJS.ErrnoException).code ?? ''] ?? error.message });
    const timer = setTimeout(() => finish({ ok: false, error: `No TLS handshake within ${Math.round(timeoutMs / 100) / 10}s` }), timeoutMs);

    // Not rejected: whether to trust it is for certificateProblem to say, with the reason.
    // Nothing is sent over this connection: it is closed as soon as the certificate is read.
    const secure = (plain?: net.Socket) => {
      // nosemgrep: problem-based-packs.insecure-transport.js-node.bypass-tls-verification.bypass-tls-verification
      const options: tls.ConnectionOptions = { rejectUnauthorized: false, host: address, servername, ...(ca ? { ca } : {}) };
      const upgraded = plain ? tls.connect({ ...options, socket: plain }) : tls.connect({ ...options, port });
      socket = upgraded;
      upgraded.once('secureConnect', () =>
        finish({
          ok: true,
          ms: elapsedSince(startedAt),
          peer: upgraded.getPeerCertificate() as PeerCertificateLike,
          authorizationError: upgraded.authorized ? null : String(upgraded.authorizationError ?? 'UNKNOWN'),
          protocol: upgraded.getProtocol(),
        })
      );
      upgraded.once('error', fail);
    };

    if (!starttls) return secure();

    const plain = net.connect({ host: address, port, family });
    socket = plain;
    plain.once('error', fail);
    plain.once('connect', () => {
      const talk = talkOver(plain, deadline);
      startTls(starttls, talk).then(
        () => { talk.release(); plain.removeAllListeners('error'); secure(plain); },
        error => fail(error as Error)
      );
    });
  });
}

export async function executeSslProbe(
  targetId: string,
  host: string,
  options: SslOptions,
  environment: SslEnvironment = {}
): Promise<ProbeResult> {
  const timestamp = new Date();
  const now = environment.now ?? timestamp.getTime();
  const trimmedHost = normalizeHost(host);
  const kind = classifyHost(trimmedHost);
  const { port } = options;

  if (kind === 'invalid') return failedProbe(targetId, timestamp, `Invalid host: ${host}`);
  if (!Number.isInteger(port) || port < 1 || port > 65535) return failedProbe(targetId, timestamp, `Invalid port: ${port}`);
  if (isMachineOnlyAddress(trimmedHost)) return failedProbe(targetId, timestamp, 'ClearPing does not make requests to link-local addresses');

  let address = trimmedHost;
  let family: AddressFamily = kind === 'ipv6' ? 6 : 4;
  if (environment.connectTo) {
    address = environment.connectTo.address;
    family = environment.connectTo.family;
  } else if (kind === 'hostname') {
    const resolved = await resolveHost(trimmedHost, options.ipVersion);
    if (!resolved.ok) return failedProbe(targetId, timestamp, resolved.error);
    if (resolved.addresses.some(isMachineOnlyAddress)) {
      return failedProbe(targetId, timestamp, `${trimmedHost} resolves to a link-local address, which ClearPing does not make requests to`);
    }
    address = resolved.address;
    family = resolved.family;
  }
  const resolvedAddress = kind === 'hostname' ? address : undefined;

  // A name is asked for by name (SNI), so a server holding several certificates picks the right one. An address is not.
  const outcome = await handshake(address, family, port, kind === 'hostname' ? trimmedHost : undefined, options.starttls, options.timeout ?? TIMEOUT_MS, environment.ca);
  if (!outcome.ok) {
    console.log(`[SSL] ${trimmedHost}:${port}: ${outcome.error}`);
    return failedProbe(targetId, timestamp, outcome.error, { resolvedAddress });
  }

  const certificate = readCertificate(outcome.peer, now);
  const details: ProbeDetails = {
    ...(certificate ? { certificate } : {}),
    ...(certificate?.validTo !== undefined ? { certExpiresAt: certificate.validTo } : {}),
    ...(outcome.protocol ? { tlsProtocol: outcome.protocol } : {}),
    tlsMs: outcome.ms,
  };

  if (!certificate) return failedProbe(targetId, timestamp, 'The server presented no certificate', { resolvedAddress, details });
  const problem = certificateProblem(outcome.authorizationError, certificate, trimmedHost, now);
  if (problem) {
    logReading({ success: false, packetLoss: 100 }, `[SSL] ${trimmedHost}:${port}: ${problem}`);
    return failedProbe(targetId, timestamp, problem, { resolvedAddress, details });
  }

  const result = summarizeProbe({ targetId, timestamp, latencies: [outcome.ms], attempted: 1, failureReason: '', resolvedAddress, details });
  logReading(result, `[SSL] ${trimmedHost}:${port}: valid, ${certificate.daysLeft} days left (${certificate.issuer ?? 'unknown issuer'})`);
  return result;
}

/** The settings of an SSL monitor as the probe takes them. */
export function sslOptionsOf(config: ProbeConfig, ipVersion: ProbeIpVersion): SslOptions {
  return { port: config.port ?? 443, starttls: config.starttls, ipVersion };
}
