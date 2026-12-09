import { describe, expect, it } from 'vitest'
import { expandIpv6, parseBlacklistTarget, reverseAddress, reverseIpv4, reverseIpv6 } from './address'

describe('parseBlacklistTarget', () => {
  it('takes one IPv4 address', () => {
    expect(parseBlacklistTarget('192.0.2.7')).toEqual({ ok: true, subject: { kind: 'ip', addresses: ['192.0.2.7'], text: '192.0.2.7' } })
  })

  it('takes a /32 as the one address', () => {
    expect(parseBlacklistTarget('192.0.2.7/32')).toMatchObject({ ok: true, subject: { addresses: ['192.0.2.7'], text: '192.0.2.7' } })
  })

  it('takes a /24 and lists its 256 addresses, from the network address', () => {
    const result = parseBlacklistTarget('192.0.2.77/24')
    expect(result).toMatchObject({ ok: true, subject: { kind: 'ip', text: '192.0.2.0/24' } })
    if (result.ok && result.subject.kind === 'ip') {
      expect(result.subject.addresses).toHaveLength(256)
      expect(result.subject.addresses[0]).toBe('192.0.2.0')
      expect(result.subject.addresses[255]).toBe('192.0.2.255')
    }
  })

  it('refuses a network larger than a /24', () => {
    expect(parseBlacklistTarget('192.0.2.0/23')).toMatchObject({ ok: false })
    expect(parseBlacklistTarget('192.0.2.0/33')).toMatchObject({ ok: false })
  })

  it('takes a range, with or without spaces around the dash', () => {
    const spaced = parseBlacklistTarget('198.51.100.5 - 198.51.100.8')
    expect(spaced).toMatchObject({ ok: true, subject: { addresses: ['198.51.100.5', '198.51.100.6', '198.51.100.7', '198.51.100.8'], text: '198.51.100.5-198.51.100.8' } })
    expect(parseBlacklistTarget('198.51.100.5-198.51.100.8')).toEqual(spaced)
  })

  it('crosses a boundary between octets in a range', () => {
    expect(parseBlacklistTarget('198.51.100.254-198.51.101.1')).toMatchObject({ ok: true, subject: { addresses: ['198.51.100.254', '198.51.100.255', '198.51.101.0', '198.51.101.1'] } })
  })

  it('refuses a range that ends first or has more than 256 addresses', () => {
    expect(parseBlacklistTarget('198.51.100.9-198.51.100.1')).toEqual({ ok: false, error: 'The range ends before it starts' })
    expect(parseBlacklistTarget('198.51.100.0-198.51.101.0')).toMatchObject({ ok: false, error: expect.stringContaining('257') })
    expect(parseBlacklistTarget('198.51.100.0-198.51.100.255')).toMatchObject({ ok: true })
  })

  it('takes an IPv6 address, lower-cased, and refuses an IPv6 range or zone', () => {
    expect(parseBlacklistTarget('2001:DB8::1')).toMatchObject({ ok: true, subject: { kind: 'ip', addresses: ['2001:db8::1'] } })
    expect(parseBlacklistTarget('[2001:db8::1]')).toMatchObject({ ok: true, subject: { addresses: ['2001:db8::1'] } })
    expect(parseBlacklistTarget('2001:db8::/64')).toMatchObject({ ok: false })
    expect(parseBlacklistTarget('fe80::1%eth0')).toMatchObject({ ok: false })
  })

  it('takes a domain name, lower-cased and without a trailing dot', () => {
    expect(parseBlacklistTarget('Mail.Example.NET.')).toEqual({ ok: true, subject: { kind: 'domain', domain: 'mail.example.net', text: 'mail.example.net' } })
  })

  it('refuses what is neither', () => {
    for (const bad of ['', '   ', 'localhost', '999.1.1.1', '192.0.2.1/abc', 'exa mple.net', '1.2.3']) {
      expect(parseBlacklistTarget(bad).ok).toBe(false)
    }
  })
})

describe('reversing an address for a list', () => {
  it('writes the octets of an IPv4 address backwards', () => {
    expect(reverseIpv4('192.0.2.1')).toBe('1.2.0.192')
    expect(reverseAddress('127.0.0.2')).toBe('2.0.0.127')
  })

  it('writes every nibble of an IPv6 address backwards, with dots', () => {
    expect(reverseIpv6('2001:db8::1')).toBe('1.0.0.0.0.0.0.0.0.0.0.0.0.0.0.0.0.0.0.0.0.0.0.0.8.b.d.0.1.0.0.2')
    expect(reverseAddress('2001:db8::1')).toBe(reverseIpv6('2001:db8::1'))
  })

  it('expands compressed and embedded-IPv4 addresses', () => {
    expect(expandIpv6('::1')).toBe('00000000000000000000000000000001')
    expect(expandIpv6('2001:db8:0:0:0:0:0:1')).toBe('20010db8000000000000000000000001')
    expect(expandIpv6('::ffff:192.0.2.1')).toBe('00000000000000000000ffffc0000201')
    expect(() => expandIpv6('nope')).toThrow()
  })
})
