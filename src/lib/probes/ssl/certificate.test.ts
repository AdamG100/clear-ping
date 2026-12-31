import { X509Certificate } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { CA, LEAF, SELF_SIGNED } from '../../__fixtures__/certificates'
import { altNamesOf, certificateProblem, readCertificate, type PeerCertificateLike } from './certificate'

const DAY = 86_400_000

/** A certificate as a TLS socket reports it, made from the fixture's own bytes. */
function peerOf(pem: string): PeerCertificateLike {
  const certificate = new X509Certificate(pem)
  const parts = (text: string) => Object.fromEntries(text.split('\n').map(line => [line.slice(0, line.indexOf('=')), line.slice(line.indexOf('=') + 1)]))
  return {
    subject: parts(certificate.subject),
    issuer: parts(certificate.issuer),
    subjectaltname: certificate.subjectAltName,
    valid_from: certificate.validFrom,
    valid_to: certificate.validTo,
  }
}

const NOW = Date.UTC(2027, 0, 15)

describe('readCertificate', () => {
  it('reads who it is for, who issued it, its names and the days it has left', () => {
    const certificate = readCertificate(peerOf(LEAF), NOW)!
    expect(certificate.subject).toBe('good.example.net')
    expect(certificate.issuer).toBe('Example Test Authority')
    expect(certificate.altNames).toEqual(['good.example.net', 'www.example.net'])
    // Valid to 1 January 2120.
    expect(certificate.validTo).toBe(Date.UTC(2120, 0, 1))
    expect(certificate.daysLeft).toBeCloseTo((Date.UTC(2120, 0, 1) - NOW) / DAY, 0)
  })

  it('counts days left as negative once it has run out', () => {
    expect(readCertificate(peerOf(LEAF), Date.UTC(2120, 0, 11))!.daysLeft).toBe(-10)
  })

  it('has nothing to say about a handshake that presented none', () => {
    expect(readCertificate({}, NOW)).toBeUndefined()
    expect(readCertificate(undefined, NOW)).toBeUndefined()
  })

  it('reads the names out of the subject alternative names', () => {
    expect(altNamesOf('DNS:a.example.net, IP Address:192.0.2.1, email:x@example.net')).toEqual(['a.example.net', '192.0.2.1'])
    expect(altNamesOf(undefined)).toEqual([])
  })

  it('keeps no name longer than a name can be, since it is kept with every reading', () => {
    const long = 'a'.repeat(5000)
    const certificate = readCertificate({ ...peerOf(LEAF), subject: { CN: long }, issuer: { O: long }, subjectaltname: Array(30).fill(`DNS:${long}`).join(', ') }, NOW)!
    expect(JSON.stringify(certificate).length).toBeLessThan(6500)
  })
})

describe('certificateProblem', () => {
  const leaf = readCertificate(peerOf(LEAF), NOW)!

  it('finds nothing wrong with a certificate that is trusted, current and for the name', () => {
    expect(certificateProblem(null, leaf, 'good.example.net', NOW)).toBeNull()
  })

  it('says a certificate has expired, and since when', () => {
    const later = Date.UTC(2120, 0, 11)
    expect(certificateProblem(null, readCertificate(peerOf(LEAF), later), 'good.example.net', later)).toBe('The certificate expired 10 days ago (on 2120-01-01)')
  })

  it('calls an expired certificate expired even when the library found something else first', () => {
    const later = Date.UTC(2120, 0, 11)
    const problem = certificateProblem('DEPTH_ZERO_SELF_SIGNED_CERT', readCertificate(peerOf(SELF_SIGNED), later), 'self.example.net', later)
    expect(problem).toMatch(/^The certificate expired 10 days ago/)
  })

  it('says a certificate is not valid yet, and from when', () => {
    const before = Date.UTC(2019, 5, 1)
    expect(certificateProblem(null, readCertificate(peerOf(LEAF), before), 'good.example.net', before)).toBe('The certificate is not valid until 2020-01-01')
  })

  it('says a certificate is self-signed', () => {
    const own = readCertificate(peerOf(SELF_SIGNED), NOW)!
    expect(certificateProblem('DEPTH_ZERO_SELF_SIGNED_CERT', own, 'self.example.net', NOW)).toMatch(/self-signed/)
    expect(certificateProblem('SELF_SIGNED_CERT_IN_CHAIN', leaf, 'good.example.net', NOW)).toMatch(/not trusted/)
  })

  it('says when the issuer is not trusted, which is also how a missing intermediate looks', () => {
    for (const code of ['UNABLE_TO_VERIFY_LEAF_SIGNATURE', 'UNABLE_TO_GET_ISSUER_CERT_LOCALLY']) {
      expect(certificateProblem(code, leaf, 'good.example.net', NOW)).toMatch(/issuer that is not trusted.*intermediate/)
    }
  })

  it('says which names a certificate is for when it is not for the one asked', () => {
    expect(certificateProblem('ERR_TLS_CERT_ALTNAME_INVALID', leaf, 'other.example.net', NOW)).toBe(
      'The certificate is not valid for other.example.net: it is for good.example.net, www.example.net'
    )
    expect(certificateProblem('ERR_TLS_CERT_ALTNAME_INVALID', { ...leaf, altNames: [] }, 'other.example.net', NOW)).toBe('The certificate is not valid for other.example.net')
  })

  it('names the code for anything else, so it can be looked up', () => {
    expect(certificateProblem('CERT_REVOKED', leaf, 'good.example.net', NOW)).toBe('The certificate has been revoked')
    expect(certificateProblem('SOMETHING_NEW', leaf, 'good.example.net', NOW)).toBe('The certificate is not trusted (SOMETHING_NEW)')
  })

  it('keeps the authority fixture a real authority, so the other two are what they say they are', () => {
    expect(new X509Certificate(LEAF).checkIssued(new X509Certificate(CA))).toBe(true)
    expect(new X509Certificate(LEAF).verify(new X509Certificate(CA).publicKey)).toBe(true)
    expect(new X509Certificate(SELF_SIGNED).verify(new X509Certificate(SELF_SIGNED).publicKey)).toBe(true)
  })
})
