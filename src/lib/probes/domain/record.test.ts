import { describe, expect, it } from 'vitest'
import { EXAMPLE_CO_UK, EXAMPLE_COM, EXAMPLE_DE, EXAMPLE_ORG } from '../../__fixtures__/rdap-responses'
import { readDomainRecord } from './record'

describe('readDomainRecord', () => {
  it('reads the dates, the registrar and the status out of what Verisign answers', () => {
    expect(readDomainRecord(EXAMPLE_COM, 'example.com')).toEqual({
      name: 'EXAMPLE.COM',
      registeredAt: Date.UTC(1995, 7, 14, 4),
      expiresAt: Date.UTC(2027, 7, 13, 4),
      registrar: 'RESERVED-Internet Assigned Numbers Authority',
      status: ['client delete prohibited', 'client transfer prohibited', 'client update prohibited'],
    })
  })

  it('reads the same from an answer whose events come in another order, with milliseconds', () => {
    const record = readDomainRecord(EXAMPLE_ORG, 'example.org')!
    expect(record.expiresAt).toBe(Date.UTC(2027, 7, 30, 4))
    expect(record.registeredAt).toBe(Date.UTC(1995, 7, 31, 4))
    expect(record.registrar).toBe('ICANN')
  })

  it('leaves out an expiry a registry does not give, and still has the registrar', () => {
    const record = readDomainRecord(EXAMPLE_CO_UK, 'example.co.uk')!
    expect(record.expiresAt).toBeUndefined()
    expect(record.registrar).toBe('Nominet UK')
    expect(record.registeredAt).toBe(Date.UTC(1996, 10, 26, 12))
  })

  it('has neither where a registry gives neither', () => {
    expect(readDomainRecord(EXAMPLE_DE, 'example.de')).toEqual({ name: 'example.de', status: ['active'] })
  })

  it('is case-blind about the name asked, and about a dot at its end', () => {
    expect(readDomainRecord(EXAMPLE_COM, 'Example.Com.')).not.toBeNull()
  })

  it('is not an answer about a domain if it is for another name', () => {
    expect(readDomainRecord(EXAMPLE_COM, 'www.example.com')).toBeNull()
  })

  it('is not an answer about a domain if it is not a domain object', () => {
    expect(readDomainRecord({ objectClassName: 'nameserver', ldhName: 'example.com' }, 'example.com')).toBeNull()
    expect(readDomainRecord({ errorCode: 404, title: 'Not Found' }, 'example.com')).toBeNull()
    expect(readDomainRecord(null, 'example.com')).toBeNull()
    expect(readDomainRecord('text', 'example.com')).toBeNull()
  })

  it('ignores dates that are not dates, and keeps what is left', () => {
    const record = readDomainRecord({ objectClassName: 'domain', ldhName: 'example.net', events: [{ eventAction: 'expiration', eventDate: 'soon' }, { eventAction: 'registration', eventDate: '2020-01-02T03:04:05Z' }] }, 'example.net')!
    expect(record.expiresAt).toBeUndefined()
    expect(record.registeredAt).toBe(Date.UTC(2020, 0, 2, 3, 4, 5))
  })

  it('does not keep more of a status list than it says it needs', () => {
    const record = readDomainRecord({ objectClassName: 'domain', ldhName: 'example.net', status: Array.from({ length: 30 }, (_, index) => `s${index}`) }, 'example.net')!
    expect(record.status).toHaveLength(10)
  })
})
