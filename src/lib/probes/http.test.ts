import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import http from 'node:http'
import type { AddressInfo } from 'node:net'
import { executeHttpProbe, judgeBody, requestHeaders } from './http'

/** What the probe sends and checks, against a server on this machine that says what it was sent. */

interface Seen {
  method?: string
  headers: http.IncomingHttpHeaders
  body: string
  count: number
}

let server: http.Server
let port = 0
let seen: Seen = { headers: {}, body: '', count: 0 }
let answer: { status: number; type: string; body: string } = { status: 200, type: 'application/json', body: '{}' }

beforeAll(async () => {
  server = http.createServer((request, response) => {
    const chunks: Buffer[] = []
    request.on('data', chunk => chunks.push(chunk))
    request.on('end', () => {
      seen = { method: request.method, headers: request.headers, body: Buffer.concat(chunks).toString('utf8'), count: seen.count + 1 }
      response.writeHead(answer.status, { 'Content-Type': answer.type })
      response.end(request.method === 'HEAD' ? undefined : answer.body)
    })
  })
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
  port = (server.address() as AddressInfo).port
})

afterAll(() => new Promise<void>(resolve => server.close(() => resolve())))

function probe(config: Parameters<typeof executeHttpProbe>[2]) {
  seen = { headers: {}, body: '', count: 0 }
  return executeHttpProbe('t', '127.0.0.1', { scheme: 'http', port, path: '/health', interval: 0, ...config })
}

describe('what an API monitor sends', () => {
  it('sends the method, the headers and the body, and says them once', async () => {
    answer = { status: 200, type: 'application/json', body: '{"ok":true}' }
    const result = await probe({
      method: 'POST',
      headers: [{ name: 'Authorization', value: 'Bearer abc' }, { name: 'X-Source', value: 'clearping' }],
      body: '{"hello":"world"}',
    })
    expect(result.success).toBe(true)
    expect(seen.method).toBe('POST')
    expect(seen.headers.authorization).toBe('Bearer abc')
    expect(seen.headers['x-source']).toBe('clearping')
    expect(seen.headers['content-type']).toBe('application/json')
    expect(seen.body).toBe('{"hello":"world"}')
    // A POST that is repeated is a record made again.
    expect(seen.count).toBe(1)
  })

  it('sends a body as the content type it was given, unless a header says otherwise', async () => {
    await probe({ method: 'PUT', body: 'a=1&b=2', bodyType: 'application/x-www-form-urlencoded' })
    expect(seen.headers['content-type']).toBe('application/x-www-form-urlencoded')
    await probe({ method: 'PUT', body: '<a/>', bodyType: 'application/xml', headers: [{ name: 'content-type', value: 'text/xml' }] })
    expect(seen.headers['content-type']).toBe('text/xml')
  })

  it('asks a GET three times, as a web page is', async () => {
    await probe({ method: 'GET' })
    expect(seen.count).toBe(3)
  })

  it('sends a HEAD, and a DELETE once', async () => {
    await probe({ method: 'HEAD' })
    expect(seen.method).toBe('HEAD')
    expect(seen.count).toBe(3)
    await probe({ method: 'DELETE' })
    expect(seen.method).toBe('DELETE')
    expect(seen.count).toBe(1)
  })

  it('does not send a header that has no value', () => {
    expect(requestHeaders({ headers: [{ name: 'X-Missing' }] })['X-Missing']).toBeUndefined()
  })

  it('lets the monitor\'s own header replace ours, whatever its case', () => {
    const headers = requestHeaders({ headers: [{ name: 'user-agent', value: 'custom' }, { name: 'ACCEPT', value: 'application/json' }] })
    expect(headers['user-agent']).toBe('custom')
    expect(headers['User-Agent']).toBeUndefined()
    expect(headers.ACCEPT).toBe('application/json')
    expect(headers.Accept).toBeUndefined()
  })
})

describe('what an API monitor checks of the answer', () => {
  it('passes when every JSON check holds', async () => {
    answer = { status: 200, type: 'application/json', body: '{"data":{"items":[{"status":"ready"}],"count":3}}' }
    const result = await probe({
      jsonChecks: [
        { path: 'data.items[0].status', operator: 'equals', value: 'ready' },
        { path: 'data.count', operator: 'lessThan', value: '10' },
      ],
    })
    expect(result.success).toBe(true)
  })

  it('fails with the check that did not hold', async () => {
    answer = { status: 200, type: 'application/json', body: '{"data":{"items":[{"status":"down"}]}}' }
    const result = await probe({ jsonChecks: [{ path: 'data.items[0].status', operator: 'equals', value: 'ready' }] })
    expect(result.success).toBe(false)
    expect(result.errorMessage).toBe('JSON check failed: data.items[0].status is "down", expected "ready"')
  })

  it('fails on an answer that is not JSON', async () => {
    answer = { status: 200, type: 'text/html', body: '<html>maintenance</html>' }
    const result = await probe({ jsonChecks: [{ path: 'a', operator: 'exists' }] })
    expect(result.success).toBe(false)
    expect(result.errorMessage).toBe('The response is not JSON, so its JSON checks could not be run')
  })

  it('fails on the status before it reads the body', async () => {
    answer = { status: 503, type: 'application/json', body: '{"a":1}' }
    const result = await probe({ jsonChecks: [{ path: 'a', operator: 'exists' }] })
    expect(result.errorMessage).toBe('HTTP 503')
  })

  it('takes the status it was told to expect, and a keyword as well', async () => {
    answer = { status: 201, type: 'application/json', body: '{"created":true}' }
    expect((await probe({ method: 'POST', body: '{}', expectedStatus: 201, keyword: 'created', jsonChecks: [{ path: 'created', operator: 'equals', value: 'true' }] })).success).toBe(true)
    expect((await probe({ method: 'POST', body: '{}', expectedStatus: 200 })).errorMessage).toBe('HTTP 201 (expected 200)')
  })
})

describe('judgeBody', () => {
  it('says the keyword before the JSON', () => {
    expect(judgeBody('{}', { keyword: 'x', jsonChecks: [{ path: 'a', operator: 'exists' }] })).toBe('Response did not contain "x"')
  })

  it('says when an answer was too long to be read as JSON', () => {
    expect(judgeBody('{"a":', { jsonChecks: [{ path: 'a', operator: 'exists' }] }, true)).toContain('longer than 512 KB')
  })

  it('has nothing to say about a body nobody asked about', () => {
    expect(judgeBody('anything', {})).toBeNull()
  })
})

describe('where it will not send', () => {
  it('refuses a link-local address, where a cloud provider keeps its metadata', async () => {
    const result = await executeHttpProbe('t', '169.254.169.254', { scheme: 'http', path: '/latest/meta-data/', method: 'GET' })
    expect(result.success).toBe(false)
    expect(result.errorMessage).toContain('link-local')
  })

  it('refuses it written as IPv6 too', async () => {
    const result = await executeHttpProbe('t', 'fe80::1', { scheme: 'http' })
    expect(result.success).toBe(false)
    expect(result.errorMessage).toContain('link-local')
  })
})
