import type { CertificateReading } from '@/types/probe';

/**
 * Reading a certificate a server presented, and saying what is wrong with it.
 *
 * Pure: the SSL probe hands over what the handshake found, with the moment it
 * is judged at, so every way a certificate can be bad is tested without a
 * server.
 */

const DAY_MS = 86_400_000;

/** As long as a DNS name can be. A certificate can hold far longer names, and what is read here is kept with every reading. */
const MAX_NAME = 255;

/** The parts of a peer certificate Node gives that are read here. */
export interface PeerCertificateLike {
  subject?: Record<string, string | string[] | undefined>;
  issuer?: Record<string, string | string[] | undefined>;
  subjectaltname?: string;
  valid_from?: string;
  valid_to?: string;
}

/** A name from a certificate's subject or issuer: its organisation if it has one, otherwise its common name. */
function nameOf(entry: PeerCertificateLike['subject'], prefer: 'O' | 'CN'): string | undefined {
  const first = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value)?.trim().slice(0, MAX_NAME) || undefined;
  return prefer === 'O' ? first(entry?.O) ?? first(entry?.CN) : first(entry?.CN) ?? first(entry?.O);
}

function timeOf(value: string | undefined): number | undefined {
  const time = value ? Date.parse(value) : NaN;
  return Number.isFinite(time) ? time : undefined;
}

/** The names a certificate is valid for, from its subject alternative names ("DNS:a.example.net, IP Address:192.0.2.1"). */
export function altNamesOf(subjectaltname: string | undefined): string[] {
  return (subjectaltname ?? '')
    .split(',')
    .map(part => part.trim())
    .filter(part => /^(DNS|IP Address):/.test(part))
    .map(part => part.slice(part.indexOf(':') + 1).trim())
    .filter(Boolean);
}

/** What is shown about a certificate, as of `now`. Nothing for a handshake that presented none. */
export function readCertificate(peer: PeerCertificateLike | undefined, now: number): CertificateReading | undefined {
  if (!peer || (!peer.valid_to && !peer.subject)) return undefined;
  const validTo = timeOf(peer.valid_to);
  const validFrom = timeOf(peer.valid_from);
  return {
    subject: nameOf(peer.subject, 'CN'),
    issuer: nameOf(peer.issuer, 'O'),
    ...(validFrom !== undefined ? { validFrom } : {}),
    ...(validTo !== undefined ? { validTo, daysLeft: Math.round(((validTo - now) / DAY_MS) * 10) / 10 } : {}),
    altNames: altNamesOf(peer.subjectaltname).slice(0, 20).map(name => name.slice(0, MAX_NAME)),
  };
}

const date = (time: number) => new Date(time).toISOString().slice(0, 10);

const days = (count: number) => `${count} day${count === 1 ? '' : 's'}`;

/**
 * Why the certificate cannot be trusted, in words for whoever runs the
 * monitor, or null when it can. `code` is what the TLS library found wrong, if
 * anything. Its dates are read here too, as the library stops at the first
 * thing it finds: a certificate that is both expired and self-signed is
 * most usefully called expired.
 */
export function certificateProblem(code: string | null | undefined, certificate: CertificateReading | undefined, host: string, now: number): string | null {
  if (certificate?.validTo !== undefined && certificate.validTo < now) {
    const ago = Math.max(1, Math.floor((now - certificate.validTo) / DAY_MS));
    return `The certificate expired ${ago <= 1 ? 'today or yesterday' : `${days(ago)} ago`} (on ${date(certificate.validTo)})`;
  }
  if (certificate?.validFrom !== undefined && certificate.validFrom > now) {
    return `The certificate is not valid until ${date(certificate.validFrom)}`;
  }
  if (!code) return null;

  switch (code) {
    case 'CERT_HAS_EXPIRED':
      return 'The certificate has expired';
    case 'CERT_NOT_YET_VALID':
      return 'The certificate is not valid yet';
    case 'DEPTH_ZERO_SELF_SIGNED_CERT':
      return 'The certificate is self-signed, so nothing vouches for it';
    case 'SELF_SIGNED_CERT_IN_CHAIN':
      return 'The certificate chain ends in a certificate that is not trusted (a self-signed one)';
    case 'UNABLE_TO_VERIFY_LEAF_SIGNATURE':
    case 'UNABLE_TO_GET_ISSUER_CERT':
    case 'UNABLE_TO_GET_ISSUER_CERT_LOCALLY':
      return 'The certificate was signed by an issuer that is not trusted, or the server did not send the intermediate certificate that links it to one';
    case 'ERR_TLS_CERT_ALTNAME_INVALID': {
      const names = certificate?.altNames ?? [];
      return names.length > 0
        ? `The certificate is not valid for ${host}: it is for ${names.slice(0, 5).join(', ')}${names.length > 5 ? ' and more' : ''}`
        : `The certificate is not valid for ${host}`;
    }
    case 'CERT_REVOKED':
      return 'The certificate has been revoked';
    default:
      return `The certificate is not trusted (${code})`;
  }
}
