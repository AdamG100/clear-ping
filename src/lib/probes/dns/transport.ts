import { Resolver } from 'dns/promises';
import http from 'http';
import http2 from 'http2';
import https from 'https';
import net, { isIP } from 'net';
import type { Readable } from 'stream';
import tls from 'tls';
import type { DnsRecordType, DnsResolver } from '@/types/probe';
import { parseDohServer, parseDotServer } from './resolvers';
import { RCODE_NXDOMAIN, decodeReply, encodeQuery, frameMessage, rcodeName, unframeMessage } from './wire';
import { elapsedSince } from '../result';
import { guardedLookup, machineOnlyProblem, resolveHost } from '../resolve';

/**
 * Asking one resolver one question, over whichever way it is asked.
 *
 * Each protocol is opened once and then asked repeatedly, because that is how
 * it is used. A browser speaking DNS over HTTPS keeps its connection to the
 * resolver open and sends every lookup down it, and a system doing DNS over
 * TLS does the same. Timing a fresh TLS handshake for every question would
 * measure something nobody waits for, and make an encrypted resolver look
 * several times slower than it is. So the connection is opened once, the time
 * that took is reported by itself, and the questions that follow are timed
 * alone.
 */

export type QueryOutcome = { answered: true; answers: string[] } | { answered: false; error: string };

export interface ResolverSession {
  /** dot, doh: how long the connection took to open, in milliseconds. */
  connectMs?: number;
  query: () => Promise<QueryOutcome>;
  /** Let go of the connection. Safe to call once the questions are done. */
  close: () => void;
}

/** Node's names for "no such name" and "no record of that type": answers, not failures. */
const NEGATIVE_ANSWERS = new Set(['ENOTFOUND', 'ENODATA']);

function reasonFor(error: unknown, fallback: string): string {
  return error instanceof Error && error.message ? error.message : fallback;
}

/** A reply taken apart, as the outcome of the query that got it. */
function outcomeOf(message: Buffer, recordType: DnsRecordType): QueryOutcome {
  const reply = decodeReply(message, recordType);
  if (reply.rcode === 0 || reply.rcode === RCODE_NXDOMAIN) return { answered: true, answers: reply.answers };
  return { answered: false, error: `Resolver answered ${rcodeName(reply.rcode)}` };
}

// ─── Plain DNS ──────────────────────────────────────────────────────────────

/**
 * Plain DNS to one server's address, bypassing the system resolver entirely so
 * the timing is that server's and nobody else's cache.
 */
function plainSession(server: string, name: string, recordType: DnsRecordType, timeout: number): ResolverSession {
  // The resolver enforces `timeout` itself, so there is no dangling timer left
  // running after a fast answer.
  const resolver = new Resolver({ timeout, tries: 1 });
  resolver.setServers([server]);

  return {
    query: async () => {
      try {
        return { answered: true, answers: flattenAnswers(await resolver.resolve(name, recordType)) };
      } catch (error) {
        const code = (error as NodeJS.ErrnoException).code;
        if (code && NEGATIVE_ANSWERS.has(code)) return { answered: true, answers: [] };
        // In the words the other two protocols use for the same thing: left
        // as the library has it, a timeout reads "queryA ETIMEOUT example.com".
        const reason: Record<string, string> = {
          ETIMEOUT: `No answer within ${timeout}ms`,
          ESERVFAIL: 'Resolver answered SERVFAIL',
          EREFUSED: 'Resolver answered REFUSED',
          ECONNREFUSED: 'Connection refused: nothing is answering DNS at this address',
        };
        return { answered: false, error: (code && reason[code]) || reasonFor(error, 'DNS query failed') };
      }
    },
    close: () => resolver.cancel(),
  };
}

/** Reduce whatever shape a record type comes back in to comparable strings. */
export function flattenAnswers(records: unknown): string[] {
  if (!Array.isArray(records)) return [];

  return records.map(record => {
    if (typeof record === 'string') return record;
    // TXT records arrive as arrays of chunks that belong together.
    if (Array.isArray(record)) return record.join('');
    if (record && typeof record === 'object') {
      const fields = record as Record<string, unknown>;
      // MX carries a priority alongside the name that matters.
      return String(fields.exchange ?? fields.value ?? fields.address ?? JSON.stringify(fields));
    }
    return String(record);
  });
}

// ─── The system resolver ────────────────────────────────────────────────────

/**
 * The system resolver.
 *
 * Deliberately the same path every other program on the machine takes — hosts
 * file, VPN or encrypted-DNS client and OS cache included — rather than a
 * direct query to whichever servers the DNS library believes are configured.
 * On machines where a local proxy or VPN handles DNS that list is wrong, and
 * every direct query was refused while the name resolved fine for everything
 * else.
 *
 * That path only ever answers with addresses, so an address is all the system
 * resolver can be asked for. A target that wants another kind of record names
 * the resolvers to ask, and they are asked directly.
 */
function systemSession(name: string, recordType: DnsRecordType, timeout: number): ResolverSession {
  if (recordType !== 'A' && recordType !== 'AAAA') {
    throw new Error(`The system resolver only looks up addresses, not ${recordType} records`);
  }

  return {
    query: async () => {
      const resolved = await resolveHost(name, recordType === 'A' ? 'ipv4' : 'ipv6', { timeoutMs: timeout });
      return resolved.ok
        ? { answered: true, answers: resolved.addresses }
        : { answered: false, error: resolved.error };
    },
    close: () => {},
  };
}

// ─── Keeping a connection ───────────────────────────────────────────────────

/**
 * The connection went before the question was answered: never sent, or cut
 * off with no reply at all. Not the resolver failing to answer, which is a
 * timeout, an error status or an error code.
 */
export class ConnectionLost extends Error {}

const CLOSED_BY_RESOLVER = 'Resolver closed the connection';

/** One open connection to a resolver, for asking questions down. */
export interface Link {
  /** Send one DNS message and wait for the reply. Rejects with `ConnectionLost` when the connection goes first. */
  exchange: (message: Buffer) => Promise<Buffer>;
  /** Whether a question can still be sent down it. */
  usable: () => boolean;
  close: () => void;
}

/**
 * A connection that is opened again when the resolver lets go of it.
 *
 * Resolvers close idle and busy connections as a matter of course, and every
 * client that keeps one open reconnects when that happens: nobody's lookup
 * fails for it. Counting the questions that were never sent as unanswered
 * reported a resolver closing a connection as several failed lookups. So a
 * question that loses its connection is asked once more on a fresh one, and
 * the time that takes is part of its time, since a client would wait for it.
 *
 * A resolver that cannot be reached again has failed for real; the questions
 * still to come fail with it, at once, rather than each waiting out a timeout.
 */
export function reconnecting(first: Link, open: () => Promise<Link>): Pick<Link, 'exchange' | 'close'> {
  let link = first;
  let unreachable: Error | null = null;

  const reopen = async () => {
    link.close();
    try {
      link = await open();
    } catch (error) {
      unreachable = error instanceof Error ? error : new Error(String(error));
      throw unreachable;
    }
  };

  return {
    exchange: async message => {
      if (unreachable) throw unreachable;
      if (!link.usable()) await reopen();
      try {
        return await link.exchange(message);
      } catch (error) {
        if (!(error instanceof ConnectionLost)) throw error;
        await reopen();
        // Lost a second time running, it is the answer that is missing.
        return link.exchange(message);
      }
    },
    close: () => link.close(),
  };
}

// ─── DNS over TLS ───────────────────────────────────────────────────────────

/**
 * DNS over TLS (RFC 7858): the ordinary message, its length in front of it,
 * down a TLS connection to port 853.
 */
async function dotSession(
  server: string,
  name: string,
  recordType: DnsRecordType,
  timeout: number
): Promise<ResolverSession> {
  const where = parseDotServer(server);
  if (!where) throw new Error(`${server} is not a DNS over TLS resolver`);

  const startedAt = performance.now();
  const first = await openDotLink(where, timeout);
  const connectMs = elapsedSince(startedAt);
  const connection = reconnecting(first, () => openDotLink(where, timeout));

  let nextId = Math.floor(Math.random() * 0xffff);

  return {
    connectMs,
    query: async () => {
      try {
        nextId = (nextId + 1) & 0xffff;
        return outcomeOf(await connection.exchange(encodeQuery(name, recordType, nextId)), recordType);
      } catch (error) {
        return { answered: false, error: reasonFor(error, 'DNS over TLS query failed') };
      }
    },
    close: connection.close,
  };
}

/** The longest framed reply there can be: two bytes of length and what they can count to. */
const MAX_DOT_REPLY_BYTES = 2 + 65_535;

async function openDotLink(where: { host: string; port: number }, timeout: number): Promise<Link> {
  const refused = machineOnlyProblem(where.host);
  if (refused) throw new Error(refused);

  const socket = await new Promise<tls.TLSSocket>((resolve, reject) => {
    const connecting = tls.connect({
      host: where.host,
      port: where.port,
      lookup: guardedLookup,
      // A certificate is issued to a name. Reached by address, the address
      // itself is what the certificate has to cover.
      servername: isIP(where.host) ? undefined : where.host,
      ALPNProtocols: ['dot'],
    });
    const timer = setTimeout(() => {
      connecting.destroy();
      reject(new Error(`No TLS connection to ${where.host} within ${timeout}ms`));
    }, timeout);

    connecting.once('secureConnect', () => {
      clearTimeout(timer);
      resolve(connecting);
    });
    connecting.once('error', error => {
      clearTimeout(timer);
      reject(error);
    });
  });

  // One question at a time, so what arrives next is the reply to it.
  let received: Buffer = Buffer.alloc(0);
  let waiting: { resolve: (message: Buffer) => void; reject: (error: Error) => void } | null = null;
  let closed = false;

  const lost = (reason: string) => {
    closed = true;
    waiting?.reject(new ConnectionLost(reason));
    waiting = null;
  };

  socket.on('data', (chunk: Buffer) => {
    received = Buffer.concat([received, chunk]);
    const framed = waiting ? unframeMessage(received) : null;
    if (framed && waiting) {
      received = Buffer.from(framed.rest);
      waiting.resolve(framed.message);
      waiting = null;
    }
    // One question, one reply: a resolver that keeps sending is not kept listening to.
    if (received.length > MAX_DOT_REPLY_BYTES) {
      lost('Resolver sent more than a DNS reply holds');
      socket.destroy();
    }
  });
  socket.on('error', error => lost(error.message || CLOSED_BY_RESOLVER));
  socket.on('close', () => lost(CLOSED_BY_RESOLVER));

  return {
    usable: () => !closed && !socket.destroyed,
    exchange: message =>
      new Promise<Buffer>((resolve, reject) => {
        if (closed || socket.destroyed) {
          reject(new ConnectionLost(CLOSED_BY_RESOLVER));
          return;
        }
        const timer = setTimeout(() => {
          waiting = null;
          // The reply may still arrive, and would then be read as the answer
          // to the next question. This connection is of no more use; the next
          // question goes down a new one.
          closed = true;
          socket.destroy();
          reject(new Error(`No answer within ${timeout}ms`));
        }, timeout);

        waiting = {
          resolve: reply => { clearTimeout(timer); resolve(reply); },
          reject: error => { clearTimeout(timer); reject(error); },
        };
        socket.write(frameMessage(message));
      }),
    close: () => {
      closed = true;
      socket.destroy();
    },
  };
}

// ─── DNS over HTTPS ─────────────────────────────────────────────────────────

const DNS_MESSAGE = 'application/dns-message';
/** A reply that fits a DNS message many times over; anything longer is not one. */
const MAX_DOH_REPLY_BYTES = 65_535;

/** Open the connection a DNS over HTTPS resolver is asked down, and say which HTTP it agreed to. */
function connectDoh(url: URL, timeout: number): Promise<{ socket: net.Socket; http2: boolean }> {
  const secure = url.protocol === 'https:';
  const port = Number(url.port) || (secure ? 443 : 80);
  // `URL` keeps the brackets on an IPv6 host; a socket wants it bare.
  const host = url.hostname.replace(/^\[|\]$/g, '');
  const refused = machineOnlyProblem(host);
  if (refused) return Promise.reject(new Error(refused));

  return new Promise((resolve, reject) => {
    const socket = secure
      ? tls.connect({
          host,
          port,
          lookup: guardedLookup,
          servername: isIP(host) ? undefined : host,
          // HTTP/2 first: it is what the standard asks for, and some resolvers
          // answer nothing else.
          ALPNProtocols: ['h2', 'http/1.1'],
        })
      : net.connect({ host, port, lookup: guardedLookup });

    const timer = setTimeout(() => {
      socket.destroy();
      reject(new Error(`No connection to ${host} within ${timeout}ms`));
    }, timeout);

    socket.once(secure ? 'secureConnect' : 'connect', () => {
      clearTimeout(timer);
      resolve({ socket, http2: secure && (socket as tls.TLSSocket).alpnProtocol === 'h2' });
    });
    socket.once('error', error => {
      clearTimeout(timer);
      reject(error);
    });
  });
}

/** Gather a reply's body, refusing one too long to be a DNS message as soon as it is. */
function collectReply(
  stream: Readable,
  status: () => number | undefined,
  resolve: (reply: Buffer) => void,
  reject: (error: Error) => void
) {
  const chunks: Buffer[] = [];
  let size = 0;

  stream.on('data', (chunk: Buffer) => {
    size += chunk.length;
    if (size <= MAX_DOH_REPLY_BYTES) {
      chunks.push(chunk);
      return;
    }
    reject(new Error('Resolver sent more than a DNS reply holds'));
    stream.destroy();
  });
  stream.on('error', reject);
  stream.on('end', () => {
    if (status() !== 200) reject(new Error(`Resolver answered HTTP ${status() ?? 'nothing'}`));
    else resolve(Buffer.concat(chunks));
  });
}

/**
 * DNS over HTTPS (RFC 8484): the ordinary message as the body of a POST, down
 * a connection that is opened once and kept. HTTP/2 where the resolver speaks
 * it, which is nearly all of them, and HTTP/1.1 where it does not.
 */
async function dohSession(
  server: string,
  name: string,
  recordType: DnsRecordType,
  timeout: number
): Promise<ResolverSession> {
  const url = parseDohServer(server);
  if (!url) throw new Error(`${server} is not a DNS over HTTPS resolver`);

  const startedAt = performance.now();
  const first = await openDohLink(url, timeout);
  const connectMs = elapsedSince(startedAt);
  const connection = reconnecting(first, () => openDohLink(url, timeout));

  // The id is zero for every question, as the standard asks, so that the same
  // question is the same request to any cache in between.
  const body = encodeQuery(name, recordType, 0);

  return {
    connectMs,
    query: async () => {
      try {
        return outcomeOf(await connection.exchange(body), recordType);
      } catch (error) {
        return { answered: false, error: reasonFor(error, 'DNS over HTTPS query failed') };
      }
    },
    close: connection.close,
  };
}

async function openDohLink(url: URL, timeout: number): Promise<Link> {
  const connection = await connectDoh(url, timeout);
  const headersFor = (body: Buffer) => ({ 'content-type': DNS_MESSAGE, accept: DNS_MESSAGE, 'content-length': body.length });

  if (connection.http2) {
    const session = http2.connect(url.origin, { createConnection: () => connection.socket });
    // Without a listener a broken connection would be an uncaught error; each
    // question finds out for itself when it is asked.
    session.on('error', () => {});
    // Told to stop sending: questions after this go down a new connection.
    let goneAway = false;
    session.on('goaway', () => { goneAway = true; });
    const usable = () => !goneAway && !session.closed && !session.destroyed;

    return {
      usable,
      exchange: body =>
        new Promise<Buffer>((resolve, reject) => {
          if (!usable()) {
            reject(new ConnectionLost(CLOSED_BY_RESOLVER));
            return;
          }

          const stream = session.request({ ':method': 'POST', ':path': url.pathname + url.search, ...headersFor(body) });
          let status: number | undefined;

          // For the whole answer, not from one byte to the next: a resolver
          // that sends a byte now and then is never quiet for long, and would
          // keep the probe waiting for as long as it liked.
          const timer = setTimeout(() => {
            reject(new Error(`No answer within ${timeout}ms`));
            stream.close(http2.constants.NGHTTP2_CANCEL);
          }, timeout);
          stream.on('close', () => clearTimeout(timer));
          stream.on('response', responseHeaders => {
            status = Number(responseHeaders[':status']);
          });
          // A stream that ends without so much as a status line was cut off
          // (reset, refused, or the connection went), not answered badly.
          const failed = (error: Error) =>
            reject(status === undefined ? new ConnectionLost(CLOSED_BY_RESOLVER) : error);
          collectReply(stream, () => status, resolve, failed);
          stream.end(body);
        }),
      close: () => session.destroy(),
    };
  }

  const secure = url.protocol === 'https:';
  const agent = secure
    ? new https.Agent({ keepAlive: true, maxSockets: 1 })
    : new http.Agent({ keepAlive: true, maxSockets: 1 });
  // The connection already opened is the one the agent is to use, and being
  // kept alive it is the one every question goes down. Set on the agent: a
  // request's own `createConnection` is ignored once it has an agent.
  Object.assign(agent, { createConnection: () => connection.socket });
  // Once the one connection is gone, or given up on, the agent would be handed
  // the same dead socket again; the next question needs a new connection.
  let gaveUp = false;
  const usable = () => !gaveUp && !connection.socket.destroyed;

  return {
    usable,
    exchange: body =>
      new Promise<Buffer>((resolve, reject) => {
        if (!usable()) {
          reject(new ConnectionLost(CLOSED_BY_RESOLVER));
          return;
        }

        let responded = false;
        let timedOut = false;
        const request = (secure ? https : http).request(
          url,
          { method: 'POST', agent, headers: headersFor(body) },
          response => {
            responded = true;
            collectReply(response, () => response.statusCode, finish(resolve), finish(reject));
          }
        );
        // Timed here and not by the socket: a socket that was already open
        // when the request was given it is never told the request's timeout.
        const timer = setTimeout(() => {
          timedOut = true;
          gaveUp = true;
          request.destroy(new Error(`No answer within ${timeout}ms`));
        }, timeout);
        const finish = <T,>(settle: (value: T) => void) => (value: T) => {
          clearTimeout(timer);
          settle(value);
        };

        request.on('error', error =>
          finish(reject)(responded || timedOut ? error : new ConnectionLost(error.message || CLOSED_BY_RESOLVER))
        );
        request.end(body);
      }),
    close: () => {
      agent.destroy();
      connection.socket.destroy();
    },
  };
}

// ─── Opening one ────────────────────────────────────────────────────────────

/**
 * Get ready to ask `resolver` for the `recordType` record of `name`. Throws if
 * the resolver cannot be reached at all, which is every question failed.
 */
export async function openResolverSession(
  resolver: DnsResolver,
  name: string,
  recordType: DnsRecordType,
  timeout: number
): Promise<ResolverSession> {
  switch (resolver.protocol) {
    case 'system':
      return systemSession(name, recordType, timeout);
    case 'udp':
      return plainSession(resolver.server ?? '', name, recordType, timeout);
    case 'dot':
      return dotSession(resolver.server ?? '', name, recordType, timeout);
    case 'doh':
      return dohSession(resolver.server ?? '', name, recordType, timeout);
  }
}
