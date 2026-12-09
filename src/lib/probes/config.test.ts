import { describe, expect, it } from 'vitest'
import {
  countsPackets,
  DEFAULT_DNS_QUERY_NAME,
  dnsQueryNameFor,
  httpUrlFor,
  ipVersionProblem,
  isApiRequest,
  isProbeType,
  nameRecordType,
  parseAddressInput,
  targetAddressLabel,
  validateProbeConfig,
} from './config'

describe('dnsQueryNameFor', () => {
  it("asks a well-known resolver for its own operator's domain", () => {
    expect(dnsQueryNameFor('1.1.1.1')).toBe('cloudflare.com')
    expect(dnsQueryNameFor('1.0.0.1')).toBe('cloudflare.com')
    expect(dnsQueryNameFor('2606:4700:4700::1111')).toBe('cloudflare.com')
    expect(dnsQueryNameFor('8.8.4.4')).toBe('google.com')
    expect(dnsQueryNameFor('9.9.9.9')).toBe('quad9.net')
    expect(dnsQueryNameFor('208.67.222.222')).toBe('opendns.com')
    expect(dnsQueryNameFor('94.140.14.14')).toBe('adguard.com')
  })

  it('asks any other server for a name every resolver has to hand', () => {
    expect(dnsQueryNameFor('198.51.100.1')).toBe(DEFAULT_DNS_QUERY_NAME)
    expect(dnsQueryNameFor('192.168.1.1')).toBe(DEFAULT_DNS_QUERY_NAME)
  })
})

describe('parseAddressInput', () => {
  it('leaves a plain host alone and suggests nothing', () => {
    expect(parseAddressInput(' example.com ')).toEqual({ host: 'example.com', config: {} })
    expect(parseAddressInput('192.0.2.1')).toEqual({ host: '192.0.2.1', config: {} })
  })

  it('does not read the colons of a bare IPv6 address as a port', () => {
    expect(parseAddressInput('2606:4700:4700::1111')).toEqual({ host: '2606:4700:4700::1111', config: {} })
    expect(parseAddressInput('[2606:4700:4700::1111]')).toEqual({ host: '2606:4700:4700::1111', config: {} })
  })

  it('takes a URL apart into host, scheme, port and path', () => {
    expect(parseAddressInput('https://example.com/health?deep=1')).toEqual({
      host: 'example.com',
      probeType: 'http',
      config: { scheme: 'https', path: '/health?deep=1' },
    })
    expect(parseAddressInput('http://192.0.2.1:8080')).toEqual({
      host: '192.0.2.1',
      probeType: 'http',
      config: { scheme: 'http', path: '/', port: 8080 },
    })
  })

  it('unwraps an IPv6 host inside a URL', () => {
    expect(parseAddressInput('https://[2001:db8::1]:8443/x').host).toBe('2001:db8::1')
  })

  it('reads host:port as a TCP target', () => {
    expect(parseAddressInput('db.internal:5432')).toEqual({
      host: 'db.internal',
      probeType: 'tcp',
      config: { port: 5432 },
    })
    expect(parseAddressInput('[2001:db8::1]:22')).toEqual({
      host: '2001:db8::1',
      probeType: 'tcp',
      config: { port: 22 },
    })
  })

  it('does not invent a port from something that is not one', () => {
    expect(parseAddressInput('example.com:99999').probeType).toBeUndefined()
    expect(parseAddressInput('example.com:http').probeType).toBeUndefined()
  })
})

describe('validateProbeConfig', () => {
  it('requires a real port for TCP', () => {
    expect(validateProbeConfig('tcp', 'example.com', {})).toMatchObject({ ok: false })
    expect(validateProbeConfig('tcp', 'example.com', { port: 0 })).toMatchObject({ ok: false })
    expect(validateProbeConfig('tcp', 'example.com', { port: 70000 })).toMatchObject({ ok: false })
    expect(validateProbeConfig('tcp', 'example.com', { port: '443' })).toMatchObject({ ok: false })
    expect(validateProbeConfig('tcp', 'example.com', { port: 443 })).toEqual({ ok: true, config: { port: 443 } })
  })

  it('fills in HTTP defaults and drops a port that is only the default', () => {
    expect(validateProbeConfig('http', 'example.com', undefined)).toEqual({
      ok: true,
      config: { scheme: 'https', path: '/' },
    })
    expect(validateProbeConfig('http', 'example.com', { scheme: 'https', port: 443 })).toEqual({
      ok: true,
      config: { scheme: 'https', path: '/' },
    })
    expect(validateProbeConfig('http', 'example.com', { scheme: 'http', port: 8080, path: '/up' })).toEqual({
      ok: true,
      config: { scheme: 'http', port: 8080, path: '/up' },
    })
  })

  it('rejects HTTP settings that could not produce a request', () => {
    expect(validateProbeConfig('http', 'example.com', { scheme: 'ftp' })).toMatchObject({ ok: false })
    expect(validateProbeConfig('http', 'example.com', { path: 'health' })).toMatchObject({ ok: false })
    expect(validateProbeConfig('http', 'example.com', { path: '/a b' })).toMatchObject({ ok: false })
    expect(validateProbeConfig('http', 'example.com', { expectedStatus: 99 })).toMatchObject({ ok: false })
    expect(validateProbeConfig('http', 'example.com', { expectedStatus: '200' })).toMatchObject({ ok: false })
  })

  it('keeps an expected status and keyword, and ignores a blank keyword', () => {
    expect(
      validateProbeConfig('http', 'example.com', { expectedStatus: 204, keyword: '  ok  ' })
    ).toEqual({ ok: true, config: { scheme: 'https', path: '/', expectedStatus: 204, keyword: 'ok' } })

    expect(validateProbeConfig('http', 'example.com', { keyword: '   ' })).toEqual({
      ok: true,
      config: { scheme: 'https', path: '/' },
    })
  })

  it('lets a DNS server target choose what to ask', () => {
    expect(
      validateProbeConfig('dns', '1.1.1.1', { queryName: 'example.org', recordType: 'MX', expectedAnswer: 'mx.example.org' })
    ).toEqual({
      ok: true,
      config: { queryName: 'example.org', recordType: 'MX', expectedAnswer: 'mx.example.org' },
    })
    expect(validateProbeConfig('dns', '1.1.1.1', { recordType: 'SRV' })).toMatchObject({ ok: false })
    expect(validateProbeConfig('dns', '1.1.1.1', { queryName: '8.8.8.8' })).toMatchObject({ ok: false })
  })

  it('gives a DNS name target only an expected answer, since the name is the question', () => {
    expect(
      validateProbeConfig('dns', 'example.com', { queryName: 'other.example', recordType: 'TXT', expectedAnswer: '192.0.2.1' })
    ).toEqual({ ok: true, config: { expectedAnswer: '192.0.2.1' } })
  })

  it('lets a DNS name target say which resolvers to ask, and then what kind of record', () => {
    expect(
      validateProbeConfig('dns', 'example.com', {
        resolvers: [{ protocol: 'udp', server: ' 1.1.1.1' }, { protocol: 'doh', server: 'dns.google' }, { protocol: 'dot', server: 'dns.quad9.net' }],
        recordType: 'MX',
        expectedAnswer: 'mx.example.com',
        queryName: 'other.example',
      })
    ).toEqual({
      ok: true,
      config: {
        resolvers: [
          { protocol: 'udp', server: '1.1.1.1' },
          { protocol: 'doh', server: 'https://dns.google/dns-query' },
          { protocol: 'dot', server: 'dns.quad9.net' },
        ],
        recordType: 'MX',
        expectedAnswer: 'mx.example.com',
      },
    })
  })

  it('stores nothing for the system resolver alone, which is what a name target has anyway', () => {
    expect(validateProbeConfig('dns', 'example.com', { resolvers: [{ protocol: 'system' }], recordType: 'TXT' })).toEqual({
      ok: true,
      config: {},
    })
    expect(validateProbeConfig('dns', 'example.com', { resolvers: [] })).toEqual({ ok: true, config: {} })
  })

  it('keeps the system resolver in a list with others, but only to be asked for addresses', () => {
    const resolvers = [{ protocol: 'system' }, { protocol: 'udp', server: '9.9.9.9' }]

    expect(validateProbeConfig('dns', 'example.com', { resolvers, recordType: 'AAAA' })).toEqual({
      ok: true,
      config: { resolvers, recordType: 'AAAA' },
    })
    expect(validateProbeConfig('dns', 'example.com', { resolvers })).toEqual({ ok: true, config: { resolvers } })

    const refused = validateProbeConfig('dns', 'example.com', { resolvers, recordType: 'TXT' })
    expect(refused.ok).toBe(false)
    expect(!refused.ok && refused.error).toContain('only looks up addresses')
  })

  it('asks a name’s resolvers for the address of the IP version the target is on', () => {
    // The form saves A with every list, so a saved A must not pin IPv6 to IPv4.
    expect(nameRecordType('A', 'ipv6')).toBe('AAAA')
    expect(nameRecordType('AAAA', 'ipv4')).toBe('A')
    expect(nameRecordType(undefined, 'ipv6')).toBe('AAAA')
    // Left to itself, or to both (which is run as one of each), the version
    // leaves the record as it was chosen.
    expect(nameRecordType(undefined)).toBe('A')
    expect(nameRecordType('AAAA', 'auto')).toBe('AAAA')
    expect(nameRecordType('A', 'both')).toBe('A')
    // Anything that is not an address has no version to follow.
    expect(nameRecordType('MX', 'ipv6')).toBe('MX')
    expect(nameRecordType('TXT', 'both')).toBe('TXT')
  })

  it('refuses a resolver that is wrong, saying which', () => {
    const refused = validateProbeConfig('dns', 'example.com', {
      resolvers: [{ protocol: 'udp', server: '1.1.1.1' }, { protocol: 'udp', server: 'not-an-address' }],
    })
    expect(refused.ok).toBe(false)
    expect(!refused.ok && refused.error).toContain('Resolver 2')
    expect(validateProbeConfig('dns', 'example.com', { resolvers: [{ protocol: 'udp', server: '1.1.1.1' }], recordType: 'SRV' })).toMatchObject({ ok: false })
  })

  it('ignores resolvers on a target that is itself a server to ask', () => {
    expect(validateProbeConfig('dns', '1.1.1.1', { resolvers: [{ protocol: 'udp', server: '9.9.9.9' }] })).toEqual({ ok: true, config: {} })
  })

  it('takes how many packets a ping probe sends, and leaves the usual 20 unsaid', () => {
    expect(validateProbeConfig('ping', 'example.com', { packets: 50 })).toEqual({ ok: true, config: { packets: 50 } })
    expect(validateProbeConfig('ping', 'example.com', { packets: 20 })).toEqual({ ok: true, config: {} })
    expect(validateProbeConfig('ping', 'example.com', { packets: null })).toEqual({ ok: true, config: {} })
    for (const packets of [4, 101, 12.5, Number.NaN, '50']) {
      expect(validateProbeConfig('ping', 'example.com', { packets })).toMatchObject({ ok: false, error: expect.stringContaining('Packets per probe') })
    }
    // Only a ping counts packets.
    expect(validateProbeConfig('tcp', 'example.com', { port: 22, packets: 50 })).toEqual({ ok: true, config: { port: 22 } })
  })

  it('strips settings that belong to a different probe', () => {
    // A target switched from HTTP to ping must not keep a path nobody can see.
    const leftovers = { port: 443, scheme: 'https', path: '/x', queryName: 'example.org' }

    expect(validateProbeConfig('ping', 'example.com', leftovers)).toEqual({ ok: true, config: {} })
    expect(validateProbeConfig('tcp', 'example.com', leftovers)).toEqual({ ok: true, config: { port: 443 } })
  })
})

describe('game server targets', () => {
  it('reads udp://host:port as a game server, IPv6 included', () => {
    expect(parseAddressInput('udp://203.0.113.5:27015')).toEqual({ host: '203.0.113.5', probeType: 'game', config: { port: 27015 } })
    expect(parseAddressInput('UDP://[2001:db8::1]:19132')).toEqual({ host: '2001:db8::1', probeType: 'game', config: { port: 19132 } })
    expect(parseAddressInput('udp://play.example.com')).toEqual({ host: 'play.example.com', probeType: 'game', config: {} })
  })

  it('needs a port, and asks the Steam query unless told otherwise', () => {
    expect(validateProbeConfig('game', 'example.com', {})).toMatchObject({ ok: false })
    expect(validateProbeConfig('game', 'example.com', { port: 70000 })).toMatchObject({ ok: false })
    expect(validateProbeConfig('game', 'example.com', { port: 27015 })).toEqual({ ok: true, config: { port: 27015, gameQuery: 'source' } })
    expect(validateProbeConfig('game', 'example.com', { port: 19132, gameQuery: 'bedrock', path: '/x' })).toEqual({
      ok: true,
      config: { port: 19132, gameQuery: 'bedrock' },
    })
    expect(validateProbeConfig('game', 'example.com', { port: 1, gameQuery: 'quake4' })).toMatchObject({ ok: false })
    expect(validateProbeConfig('game', '139.84.232.186', { port: 44998, gameQuery: 'unreachable' })).toEqual({
      ok: true,
      config: { port: 44998, gameQuery: 'unreachable' },
    })
  })
})

describe('displaying a target', () => {
  it('builds the URL an HTTP target requests', () => {
    expect(httpUrlFor('example.com')).toBe('https://example.com/')
    expect(httpUrlFor('example.com', { scheme: 'http', port: 8080, path: '/up' })).toBe('http://example.com:8080/up')
    expect(httpUrlFor('2001:db8::1', { scheme: 'https', path: '/' })).toBe('https://[2001:db8::1]/')
  })

  it('labels each kind of target the way it would be typed', () => {
    expect(targetAddressLabel({ host: '192.0.2.1', probeType: 'ping' })).toBe('192.0.2.1')
    expect(targetAddressLabel({ host: 'db.internal', probeType: 'tcp', probeConfig: { port: 5432 } })).toBe('db.internal:5432')
    expect(targetAddressLabel({ host: '192.0.2.1, 198.51.100.0/28, example.net, 192.0.2.9', probeType: 'blacklist' })).toBe('192.0.2.1, 198.51.100.0/28, example.net +1 more')
    expect(targetAddressLabel({ host: '2001:db8::1', probeType: 'tcp', probeConfig: { port: 22 } })).toBe('[2001:db8::1]:22')
    expect(targetAddressLabel({ host: '203.0.113.5', probeType: 'game', probeConfig: { port: 27015 } })).toBe('203.0.113.5:27015')
    expect(
      targetAddressLabel({ host: 'example.com', probeType: 'http', probeConfig: { scheme: 'https', path: '/health' } })
    ).toBe('https://example.com/health')
    expect(targetAddressLabel({ host: '1.1.1.1', probeType: 'dns' })).toBe('1.1.1.1')
  })
})

describe('isProbeType', () => {
  it('knows the six probes and nothing else', () => {
    expect(['ping', 'arp', 'tcp', 'game', 'http', 'dns'].every(isProbeType)).toBe(true)
    expect(isProbeType('icmp')).toBe(false)
    expect(isProbeType(undefined)).toBe(false)
  })
})

describe('ARP targets', () => {
  it('takes a packet count as ping does, and keeps the usual one unsaid', () => {
    expect(validateProbeConfig('arp', '192.168.1.20', {})).toEqual({ ok: true, config: {} })
    expect(validateProbeConfig('arp', '192.168.1.20', { packets: 10 })).toEqual({ ok: true, config: { packets: 10 } })
    expect(validateProbeConfig('arp', '192.168.1.20', { packets: 20 })).toEqual({ ok: true, config: {} })
    expect(validateProbeConfig('arp', 'printer.lan', { packets: 4 }).ok).toBe(false)
  })

  it('drops settings that belong to other probes', () => {
    expect(validateProbeConfig('arp', '192.168.1.20', { port: 80, path: '/' })).toEqual({ ok: true, config: {} })
  })

  it('refuses an IPv6 address, which has no ARP', () => {
    const checked = validateProbeConfig('arp', 'fe80::1', {})
    expect(checked.ok).toBe(false)
    expect(!checked.ok && checked.error).toMatch(/IPv4 only/)
  })

  it('refuses IPv6 and both families, and nothing else', () => {
    expect(ipVersionProblem('arp', 'ipv6')).toMatch(/IPv4 only/)
    expect(ipVersionProblem('arp', 'both')).toMatch(/IPv4 only/)
    expect(ipVersionProblem('arp', 'auto')).toBeNull()
    expect(ipVersionProblem('arp', 'ipv4')).toBeNull()
    expect(ipVersionProblem('arp', undefined)).toBeNull()
    expect(ipVersionProblem('ping', 'both')).toBeNull()
  })

  it('counts packets, as ping does', () => {
    expect(countsPackets('arp')).toBe(true)
    expect(countsPackets('ping')).toBe(true)
    expect(countsPackets('tcp')).toBe(false)
  })
})

describe('an API monitor\'s settings', () => {
  const ok = (raw: unknown) => {
    const checked = validateProbeConfig('http', 'api.example.com', raw)
    if (!checked.ok) throw new Error(checked.error)
    return checked.config
  }
  const refused = (raw: unknown) => {
    const checked = validateProbeConfig('http', 'api.example.com', raw)
    if (checked.ok) throw new Error('should have been refused')
    return checked.error
  }

  it('leaves a plain GET with nothing to say about it', () => {
    expect(ok({ method: 'GET', headers: [], jsonChecks: [] })).toEqual({ scheme: 'https', path: '/' })
  })

  it('takes a method, headers, a body and checks', () => {
    const config = ok({
      api: true,
      method: 'POST',
      headers: [{ name: 'Authorization', value: 'Bearer token' }, { name: 'X-Request-Source', value: 'clearping' }],
      body: '{"ping":true}',
      bodyType: 'text/plain',
      jsonChecks: [{ path: ' data.status ', operator: 'equals', value: 'ok' }, { path: 'data.id', operator: 'exists', value: 'ignored' }],
    })
    expect(config).toMatchObject({
      api: true,
      method: 'POST',
      body: '{"ping":true}',
      bodyType: 'text/plain',
      headers: [{ name: 'Authorization', value: 'Bearer token' }, { name: 'X-Request-Source', value: 'clearping' }],
      jsonChecks: [{ path: 'data.status', operator: 'equals', value: 'ok' }, { path: 'data.id', operator: 'exists' }],
    })
  })

  it('leaves the usual content type unsaid', () => {
    expect(ok({ method: 'POST', body: '{}', bodyType: 'application/json' }).bodyType).toBeUndefined()
  })

  it('keeps a header given without a value, which is how an edit leaves its stored one', () => {
    expect(ok({ headers: [{ name: 'X-Key' }, { name: 'X-Other', value: '' }] }).headers).toEqual([{ name: 'X-Key' }, { name: 'X-Other' }])
  })

  it('refuses a method it does not send', () => {
    expect(refused({ method: 'TRACE' })).toContain('Method must be one of')
    expect(refused({ method: 'get' })).toContain('Method must be one of')
  })

  it('refuses a body where the method has none', () => {
    expect(refused({ method: 'GET', body: 'x' })).toContain('has no body')
    expect(refused({ method: 'HEAD', body: 'x' })).toContain('has no body')
    expect(refused({ body: 'x' })).toContain('has no body')
  })

  it('refuses what is not a header', () => {
    expect(refused({ headers: [{ name: '', value: 'x' }] })).toBe('Header 1 needs a name')
    expect(refused({ headers: [{ name: 'Bad Name', value: 'x' }] })).toContain('not a header name')
    expect(refused({ headers: [{ name: 'X-A: b\r\nX-B', value: 'x' }] })).toContain('not a header name')
    expect(refused({ headers: [{ name: 'X-A', value: 'one\r\nX-Injected: yes' }] })).toContain('line break')
    expect(refused({ headers: [{ name: 'Host', value: 'other.example.com' }] })).toContain('set by ClearPing')
    expect(refused({ headers: [{ name: 'content-length', value: '3' }] })).toContain('set by ClearPing')
    expect(refused({ headers: [{ name: 'X-A', value: 'a' }, { name: 'x-a', value: 'b' }] })).toBe('x-a is given twice')
    expect(refused({ headers: [{ name: 'X-A', value: 5 }] })).toContain('must be text')
    expect(refused({ headers: 'Authorization: x' })).toBe('Headers must be a list')
  })

  it('limits how many headers, how long a value and how long a body', () => {
    expect(refused({ headers: Array.from({ length: 21 }, (_, i) => ({ name: `X-${i}`, value: 'a' })) })).toContain('20 headers at most')
    expect(refused({ headers: [{ name: 'X-A', value: 'a'.repeat(2049) }] })).toContain('2048 characters')
    expect(refused({ method: 'POST', body: 'a'.repeat(10_001) })).toContain('10,000 characters')
  })

  it('says which JSON check is wrong, and why', () => {
    expect(refused({ jsonChecks: [{ path: 'a', operator: 'exists' }, { path: 'a.', operator: 'exists' }] })).toBe('JSON check 2: The path "a." ends with a dot')
    expect(refused({ jsonChecks: [{ path: 'a', operator: 'equals' }] })).toBe('JSON check 1: Give the value that a equals')
    expect(refused({ jsonChecks: [{ path: 'a', operator: 'bigger', value: '1' }] })).toContain('operator')
    expect(refused({ jsonChecks: Array.from({ length: 11 }, () => ({ path: 'a', operator: 'exists' })) })).toContain('10 JSON checks at most')
  })

  it('has nothing for a HEAD to look at in its answer', () => {
    expect(refused({ method: 'HEAD', keyword: 'ok' })).toContain('no body back')
    expect(refused({ method: 'HEAD', jsonChecks: [{ path: 'a', operator: 'exists' }] })).toContain('no body back')
    expect(ok({ method: 'HEAD' }).method).toBe('HEAD')
  })

  it('is not kept for another kind of probe', () => {
    const tcp = validateProbeConfig('tcp', 'example.com', { port: 443, method: 'POST', headers: [{ name: 'X-A', value: 'a' }] })
    expect(tcp).toEqual({ ok: true, config: { port: 443 } })
  })
})

describe('isApiRequest', () => {
  it('is whether a probe agent has to know how to send it', () => {
    expect(isApiRequest(undefined)).toBe(false)
    expect(isApiRequest({ scheme: 'https', path: '/' })).toBe(false)
    expect(isApiRequest({ method: 'GET' })).toBe(false)
    expect(isApiRequest({ method: 'POST' })).toBe(true)
    expect(isApiRequest({ headers: [{ name: 'X-A' }] })).toBe(true)
    expect(isApiRequest({ jsonChecks: [{ path: 'a', operator: 'exists' }] })).toBe(true)
  })
})

describe('validateProbeConfig for a cron job', () => {
  it('always says its period and grace, the usual ones when not given', () => {
    expect(validateProbeConfig('heartbeat', 'cron-abcd1234', {})).toEqual({ ok: true, config: { period: 3600, grace: 300 } })
    expect(validateProbeConfig('heartbeat', 'cron-abcd1234', { period: 86400, grace: 0 })).toEqual({ ok: true, config: { period: 86400, grace: 0 } })
  })

  it('turns down a period or a grace that makes no sense', () => {
    expect(validateProbeConfig('heartbeat', 'cron-abcd1234', { period: 30 })).toMatchObject({ ok: false, error: expect.stringContaining('How often the job runs') })
    expect(validateProbeConfig('heartbeat', 'cron-abcd1234', { period: 40 * 86400 })).toMatchObject({ ok: false })
    expect(validateProbeConfig('heartbeat', 'cron-abcd1234', { period: '3600' })).toMatchObject({ ok: false })
    expect(validateProbeConfig('heartbeat', 'cron-abcd1234', { grace: -1 })).toMatchObject({ ok: false, error: expect.stringContaining('grace') })
  })

  it('has no address to show, so it shows when it expects the job', () => {
    expect(targetAddressLabel({ host: 'cron-abcd1234', probeType: 'heartbeat', probeConfig: { period: 3600 } })).toBe('Cron job, every 1 hour')
  })
})

describe('validateProbeConfig for an SSL certificate', () => {
  it('always says its port, 443 unless told', () => {
    expect(validateProbeConfig('ssl', 'example.com', {})).toEqual({ ok: true, config: { port: 443 } })
    expect(validateProbeConfig('ssl', 'example.com', { port: 8443 })).toEqual({ ok: true, config: { port: 8443 } })
  })

  it('takes STARTTLS for a mail protocol, and nothing else', () => {
    expect(validateProbeConfig('ssl', 'mail.example.com', { port: 587, starttls: 'smtp' })).toEqual({ ok: true, config: { port: 587, starttls: 'smtp' } })
    expect(validateProbeConfig('ssl', 'mail.example.com', { port: 993, starttls: 'none' })).toEqual({ ok: true, config: { port: 993 } })
    expect(validateProbeConfig('ssl', 'mail.example.com', { starttls: 'ftp' })).toMatchObject({ ok: false })
  })

  it('turns down a port that is not one', () => {
    expect(validateProbeConfig('ssl', 'example.com', { port: 0 })).toMatchObject({ ok: false })
    expect(validateProbeConfig('ssl', 'example.com', { port: '443' })).toMatchObject({ ok: false })
  })

  it('shows its host and port as its address', () => {
    expect(targetAddressLabel({ host: 'example.com', probeType: 'ssl', probeConfig: { port: 443 } })).toBe('example.com:443')
    expect(targetAddressLabel({ host: '2001:db8::1', probeType: 'ssl', probeConfig: { port: 8443 } })).toBe('[2001:db8::1]:8443')
  })
})

describe('validateProbeConfig for a domain', () => {
  it('takes a domain name and nothing else', () => {
    expect(validateProbeConfig('domainExpiry', 'example.com', {})).toEqual({ ok: true, config: {} })
    expect(validateProbeConfig('domainExpiry', 'www.example.co.uk', undefined)).toEqual({ ok: true, config: {} })
  })

  it('turns down an address and a name with no ending', () => {
    expect(validateProbeConfig('domainExpiry', '192.0.2.1', {})).toMatchObject({ ok: false, error: 'Enter a domain name, such as example.com' })
    expect(validateProbeConfig('domainExpiry', '2001:db8::1', {})).toMatchObject({ ok: false })
    expect(validateProbeConfig('domainExpiry', 'localhost', {})).toMatchObject({ ok: false })
  })
})

describe('validateProbeConfig for a blacklist monitor', () => {
  it('takes an address, a range or a domain, and refuses what is not one', () => {
    expect(validateProbeConfig('blacklist', '192.0.2.1', {})).toEqual({ ok: true, config: {} })
    expect(validateProbeConfig('blacklist', '192.0.2.0/24', undefined)).toEqual({ ok: true, config: {} })
    expect(validateProbeConfig('blacklist', 'example.net', {})).toEqual({ ok: true, config: {} })
    expect(validateProbeConfig('blacklist', '192.0.2.0/22', {})).toMatchObject({ ok: false })
    expect(validateProbeConfig('blacklist', 'localhost', {})).toMatchObject({ ok: false })
  })

  it('keeps only its own settings, and the DQS key as a header whose value is a secret', () => {
    expect(validateProbeConfig('blacklist', '192.0.2.1', { port: 80, path: '/x', checkHours: 12, resolver: '192.0.2.53', dqsKey: 'abc123' })).toEqual({
      ok: true,
      config: { checkHours: 12, resolver: '192.0.2.53', headers: [{ name: 'dqs-key', value: 'abc123' }] },
    })
  })

  it('refuses hours out of range', () => {
    expect(validateProbeConfig('blacklist', '192.0.2.1', { checkHours: 48 })).toMatchObject({ ok: false })
  })
})
