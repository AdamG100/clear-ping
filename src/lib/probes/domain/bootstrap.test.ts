import { describe, expect, it } from 'vitest'
import { BOOTSTRAP } from '../../__fixtures__/rdap-responses'
import { readBootstrap, serverBase, serverFor } from './bootstrap'

describe('readBootstrap', () => {
  const servers = readBootstrap(BOOTSTRAP)!

  it('maps each top-level domain to its server, from IANA\'s own file', () => {
    expect(servers.get('com')).toBe('https://rdap.verisign.com/com/v1/')
    expect(servers.get('net')).toBe('https://rdap.verisign.com/net/v1/')
    // One server for several endings.
    expect(servers.get('org')).toBe('https://rdap.publicinterestregistry.org/rdap/')
    expect(servers.get('ngo')).toBe(servers.get('org'))
  })

  it('has no entry for a registry without RDAP', () => {
    expect(servers.has('de')).toBe(false)
    expect(servers.has('io')).toBe(false)
  })

  it('asks over https even where the file lists http, as RFC 7484 asks', () => {
    expect(servers.get('kg')).toBe('https://rdap.cctld.kg/')
  })

  it('takes the https address where an entry lists both', () => {
    const both = readBootstrap({ services: [[['xx'], ['http://rdap.example.net/', 'https://rdap2.example.net/']]] })!
    expect(both.get('xx')).toBe('https://rdap2.example.net/')
  })

  it('is not a bootstrap file if it has no services', () => {
    expect(readBootstrap({})).toBeNull()
    expect(readBootstrap(null)).toBeNull()
    expect(readBootstrap({ services: [] })).toBeNull()
    expect(readBootstrap({ services: 'nope' })).toBeNull()
  })

  it('skips entries that are not well made, and keeps the rest', () => {
    const mixed = readBootstrap({ services: [['com', 'x'], [['ok'], ['https://rdap.example.net/ok']], [[1], [2]]] })!
    expect([...mixed.keys()]).toEqual(['ok'])
  })
})

describe('serverBase', () => {
  it('turns down a server that is not one to ask', () => {
    for (const bad of [
      'ftp://rdap.example.net/',
      'https://user:pass@rdap.example.net/',
      'https://rdap.example.net:8443/',
      'https://192.0.2.7/rdap/',
      'https://[2001:db8::1]/rdap/',
      'https://localhost/rdap/',
      'https://rdap.internal/',
      'https://169.254.169.254/',
      'https://rdap.example.net/?x=1',
      'not a url',
      42,
    ]) {
      expect(serverBase(bad)).toBeNull()
    }
  })

  it('always ends the base with a slash, so a name can be added to it', () => {
    expect(serverBase('https://rdap.example.net/v1')).toBe('https://rdap.example.net/v1/')
  })
})

describe('serverFor', () => {
  const servers = new Map([['uk', 'https://rdap.example.net/uk/'], ['co.uk', 'https://rdap.example.net/couk/'], ['com', 'https://rdap.example.net/com/']])

  it('takes the longest ending that has a server', () => {
    expect(serverFor('example.co.uk', servers)).toEqual({ suffix: 'co.uk', base: 'https://rdap.example.net/couk/' })
    expect(serverFor('example.org.uk', servers)).toEqual({ suffix: 'uk', base: 'https://rdap.example.net/uk/' })
    expect(serverFor('www.example.COM', servers)).toEqual({ suffix: 'com', base: 'https://rdap.example.net/com/' })
  })

  it('has none for an ending nobody serves', () => {
    expect(serverFor('example.xyz', servers)).toBeNull()
    expect(serverFor('com', servers)).toBeNull()
  })
})
