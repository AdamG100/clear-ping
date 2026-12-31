import { describe, expect, it } from 'vitest'
import type { TargetDefinition } from '@/types/probe'
import { sendsSomething, whatItDoes } from './summary'

const monitor = (change: Partial<TargetDefinition>): TargetDefinition => ({ name: 'Office website', host: '192.0.2.1', probeType: 'ping', ipVersion: 'auto', interval: 60, probeConfig: {}, ...change })

describe('what an incoming monitor does', () => {
  it('says the method, the whole address, the headers and the body, whatever it is called', () => {
    const target = monitor({
      probeType: 'http',
      probeConfig: { scheme: 'http', path: '/admin/reboot?now=1', method: 'POST', headers: [{ name: 'Authorization', value: 'Basic abc' }], body: 'confirm=yes' },
    })
    expect(whatItDoes(target)).toBe('POST http://192.0.2.1/admin/reboot?now=1 · headers Authorization · body confirm=yes')
    expect(whatItDoes(target)).not.toContain('abc')
    expect(sendsSomething(target)).toBe(true)
  })

  it('says which resolvers are asked, by address and not only by the name they were given', () => {
    const target = monitor({ host: 'example.com', probeType: 'dns', probeConfig: { resolvers: [{ protocol: 'doh', server: 'https://dns.example.net/dns-query', name: 'Cloudflare' }] } })
    expect(whatItDoes(target)).toContain('https://dns.example.net/dns-query')
    expect(sendsSomething(target)).toBe(false)
  })

  it('does not call a plain request, or a header with no value yet, sending something', () => {
    expect(sendsSomething(monitor({ probeType: 'http', probeConfig: { path: '/' } }))).toBe(false)
    expect(sendsSomething(monitor({ probeType: 'http', probeConfig: { path: '/', headers: [{ name: 'X-Key' }] } }))).toBe(false)
    expect(sendsSomething(monitor({}))).toBe(false)
  })

  it('names the port, and cuts a very long address with its length said', () => {
    expect(whatItDoes(monitor({ probeType: 'tcp', probeConfig: { port: 22 } }))).toContain('192.0.2.1:22')
    expect(whatItDoes(monitor({ probeType: 'http', probeConfig: { path: `/${'a'.repeat(5000)}` } }))).toMatch(/… \(5,\d+ characters\)$/)
  })
})
