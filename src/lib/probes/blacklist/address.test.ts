import { describe, expect, it } from 'vitest'
import { expandIpv6, parseBlacklistTarget, reverseAddress, reverseIpv4, reverseIpv6, summariseAddresses } from './address'

describe('parseBlacklistTarget', () => {
  const ok = (input: string) => {
    const result = parseBlacklistTarget(input)
    if (!result.ok) throw new Error(result.error)
    return result.subject
  }

  it('takes one IPv4 address', () => {
    expect(ok('192.0.2.7')).toEqual({ ips: ['192.0.2.7'], domains: [], text: '192.0.2.7' })
  })

  it('takes a /32 as the one address', () => {
    expect(ok('192.0.2.7/32')).toMatchObject({ ips: ['192.0.2.7'], text: '192.0.2.7' })
  })

  it('takes a /24 and lists its 256 addresses, from the network address', () => {
    const subject = ok('192.0.2.77/24')
    expect(subject.text).toBe('192.0.2.0/24')
    expect(subject.ips).toHaveLength(256)
    expect(subject.ips[0]).toBe('192.0.2.0')
    expect(subject.ips[255]).toBe('192.0.2.255')
  })

  it('refuses a network larger than a /24, naming it', () => {
    expect(parseBlacklistTarget('192.0.2.0/23')).toMatchObject({ ok: false, error: expect.stringContaining('192.0.2.0/23') })
    expect(parseBlacklistTarget('192.0.2.0/33')).toMatchObject({ ok: false })
  })

  it('takes a range, with or without spaces around the dash', () => {
    const spaced = ok('198.51.100.5 - 198.51.100.8')
    expect(spaced).toMatchObject({ ips: ['198.51.100.5', '198.51.100.6', '198.51.100.7', '198.51.100.8'], text: '198.51.100.5-198.51.100.8' })
    expect(ok('198.51.100.5-198.51.100.8')).toEqual(spaced)
  })

  it('crosses a boundary between octets in a range', () => {
    expect(ok('198.51.100.254-198.51.101.1').ips).toEqual(['198.51.100.254', '198.51.100.255', '198.51.101.0', '198.51.101.1'])
  })

  it('refuses a range that ends first or has more than 256 addresses', () => {
    expect(parseBlacklistTarget('198.51.100.9-198.51.100.1')).toMatchObject({ ok: false, error: expect.stringContaining('ends before it starts') })
    expect(parseBlacklistTarget('198.51.100.0-198.51.101.0')).toMatchObject({ ok: false, error: expect.stringContaining('257') })
    expect(parseBlacklistTarget('198.51.100.0-198.51.100.255')).toMatchObject({ ok: true })
  })

  it('takes an IPv6 address, lower-cased, and refuses an IPv6 range or zone', () => {
    expect(ok('2001:DB8::1').ips).toEqual(['2001:db8::1'])
    expect(ok('[2001:db8::1]').ips).toEqual(['2001:db8::1'])
    expect(parseBlacklistTarget('2001:db8::/64')).toMatchObject({ ok: false })
    expect(parseBlacklistTarget('fe80::1%eth0')).toMatchObject({ ok: false })
  })

  it('takes a domain name, lower-cased and without a trailing dot', () => {
    expect(ok('Mail.Example.NET.')).toEqual({ ips: [], domains: ['mail.example.net'], text: 'mail.example.net' })
  })

  it('takes a mix, split on commas, spaces and new lines', () => {
    const subject = ok('192.0.2.10, 198.51.100.0/30 example.net\n2001:db8::1; 203.0.113.1 - 203.0.113.2')
    expect(subject.ips).toEqual(['192.0.2.10', '198.51.100.0', '198.51.100.1', '198.51.100.2', '198.51.100.3', '2001:db8::1', '203.0.113.1', '203.0.113.2'])
    expect(subject.domains).toEqual(['example.net'])
    expect(subject.text).toBe('192.0.2.10, 198.51.100.0/30, example.net, 2001:db8::1, 203.0.113.1-203.0.113.2')
  })

  it('leaves out what is there twice', () => {
    const subject = ok('192.0.2.1, 192.0.2.1, 192.0.2.0/30, example.net, EXAMPLE.net')
    expect(subject.text).toBe('192.0.2.1, 192.0.2.0/30, example.net')
    expect(subject.ips).toEqual(['192.0.2.1', '192.0.2.0', '192.0.2.2', '192.0.2.3'])
  })

  it('names the item that is wrong', () => {
    expect(parseBlacklistTarget('192.0.2.1, 999.1.1.1, example.net')).toEqual({ ok: false, error: '999.1.1.1 is not an IP address, a range or a domain name' })
    expect(parseBlacklistTarget('example.net, localhost')).toMatchObject({ ok: false, error: expect.stringContaining('localhost') })
  })

  it('takes at most 256 addresses and domains in all', () => {
    expect(parseBlacklistTarget('192.0.2.0/24')).toMatchObject({ ok: true })
    expect(parseBlacklistTarget('192.0.2.0/24, example.net')).toMatchObject({ ok: false, error: expect.stringContaining('256') })
    expect(parseBlacklistTarget('192.0.2.0/24, 192.0.2.7')).toMatchObject({ ok: true })
  })

  it('refuses what is nothing', () => {
    for (const bad of ['', '   ', ',', 'localhost', '1.2.3']) expect(parseBlacklistTarget(bad).ok).toBe(false)
  })
})

describe('summariseAddresses', () => {
  it('shows the first few and how many more', () => {
    expect(summariseAddresses('192.0.2.1')).toBe('192.0.2.1')
    expect(summariseAddresses('192.0.2.1, 192.0.2.2, example.net, 192.0.2.9')).toBe('192.0.2.1, 192.0.2.2 +2 more')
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
