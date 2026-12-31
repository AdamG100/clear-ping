import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { spawnSync } from 'node:child_process'
import http from 'node:http'
import { appriseEnvironment, asciiJson, checkNotifyUrls, discordPayload, readAppriseLog, sendNotification } from './apprise'

/** `inside.example` leads to the metadata address, and every name asked for is noted. */
const lookedUp: string[] = []
vi.mock('@/lib/probes/resolve', () => ({
  resolveHost: async (name: string) => {
    lookedUp.push(name)
    const address = name === 'inside.example' ? '169.254.169.254' : '192.0.2.80'
    return { ok: true, address, family: 4, addresses: ['192.0.2.80', address] }
  },
}))

const configured = process.env.CLEARPING_APPRISE_BIN
const installed = spawnSync(configured || 'apprise', ['--version']).status === 0

afterEach(() => {
  if (configured === undefined) delete process.env.CLEARPING_APPRISE_BIN
  else process.env.CLEARPING_APPRISE_BIN = configured
})

describe('readAppriseLog', () => {
  it('reads each line of the log, without its timestamp', () => {
    const output = [
      '2026-10-12 23:48:18,266 - ERROR - Unparseable URL pigeon://coop',
      '2026-10-12 23:48:20,301 - WARNING - A Connection error occurred sending JSON notification to 127.0.0.1.',
      '',
    ].join('\r\n')

    expect(readAppriseLog(output)).toEqual([
      { level: 'ERROR', message: 'Unparseable URL pigeon://coop' },
      { level: 'WARNING', message: 'A Connection error occurred sending JSON notification to 127.0.0.1.' },
    ])
  })

  it('leaves out what is not the log', () => {
    const output = [
      'You must specify at least one service URL or populated configuration file.',
      "Try 'apprise --help' for more information.",
      '   1. json://127.0.0.1:8765/ok?method=POST',
      '       uid: 6e1f9ffd',
    ].join('\n')

    expect(readAppriseLog(output)).toEqual([])
  })
})

describe('a URL whose name leads to an address only this machine reaches', () => {
  it('is neither saved nor sent to', async () => {
    process.env.CLEARPING_APPRISE_BIN = '/nowhere/apprise-is-not-here'
    for (const url of ['json://inside.example/latest', 'gotifys://inside.example/token', 'discord://1/a,json://inside.example/']) {
      expect((await checkNotifyUrls([url])).detail, url).toContain('link-local')
      expect((await sendNotification([url], { title: 't', body: 'b', type: 'failure' })).detail, url).toContain('link-local')
    }
    expect(await checkNotifyUrls(['json://hooks.example/x'])).toEqual({ ok: true })
  })

  it('has nothing looked up that could be a token, a password or a topic', async () => {
    process.env.CLEARPING_APPRISE_BIN = '/nowhere/apprise-is-not-here'
    lookedUp.length = 0
    await checkNotifyUrls(['slack://to.ken/a/b', 'tgram://123:to.ken/1', 'ntfy://topic', 'json://us.er:pa.ss@hooks.example/x?key=se.cret'])
    expect(lookedUp).toEqual(['hooks.example'])
  })
})

describe('without Apprise installed', () => {
  const notification = { title: 'Router is not responding', body: '<p>Down.</p>', type: 'failure' as const }

  it('says so, and how to put it right, rather than failing in silence', async () => {
    process.env.CLEARPING_APPRISE_BIN = '/nowhere/apprise-is-not-here'

    const result = await sendNotification(['json://127.0.0.1:1/x'], notification)
    expect(result.ok).toBe(false)
    expect(result.detail).toContain('pip install apprise')
    expect(result.detail).toContain('CLEARPING_APPRISE_BIN')
  })

  it('still lets an alert be saved, having nothing to check its URLs with', async () => {
    process.env.CLEARPING_APPRISE_BIN = '/nowhere/apprise-is-not-here'
    expect(await checkNotifyUrls(['pigeon://coop'])).toEqual({ ok: true })
  })

  it('does not let one be saved that names a file for the message', async () => {
    process.env.CLEARPING_APPRISE_BIN = '/nowhere/apprise-is-not-here'
    const checked = await checkNotifyUrls(['discord://1/a?template=/etc/hostname'])
    expect(checked.ok).toBe(false)
    expect(checked.detail).toContain('template=')
  })
})

/**
 * The real program, sending to a server on this machine. Skipped where Apprise
 * is not installed; CLEARPING_APPRISE_BIN points these at one that is not on
 * the PATH.
 */
describe.skipIf(!installed)('with Apprise installed', () => {
  interface Received {
    path: string
    body: { title: string; message: string; type: string }
  }

  const received: Received[] = []
  let server: http.Server
  let base: string

  beforeAll(async () => {
    server = http.createServer((req, res) => {
      let body = ''
      req.on('data', chunk => (body += chunk))
      req.on('end', () => {
        received.push({ path: req.url ?? '', body: JSON.parse(body) })
        res.writeHead(200)
        res.end('ok')
      })
    })
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
    base = `json://127.0.0.1:${(server.address() as { port: number }).port}`
  })

  afterAll(async () => {
    await new Promise<void>(resolve => server.close(() => resolve()))
  })

  const notification = {
    title: 'Tést: Router <1> & co is not responding',
    body: '<p><b>Stops responding</b> for 3 probes in a row.</p><ul><li><b>Address:</b> a&amp;b.example</li></ul>',
    type: 'failure' as const,
  }

  it('sends the title, the type and the body, in the format the URL asks for', async () => {
    // A JSON endpoint takes any format, so each URL says which it wants.
    const result = await sendNotification(
      [`${base}/text?format=text`, `${base}/markdown?format=markdown`, `${base}/html`],
      notification
    )
    expect(result).toEqual({ ok: true })

    const sent = Object.fromEntries(received.map(entry => [entry.path, entry.body]))
    expect(sent['/text']).toMatchObject({
      title: 'Tést: Router <1> & co is not responding',
      type: 'failure',
      message: 'Stops responding for 3 probes in a row.\n- Address: a&b.example',
    })
    expect(sent['/markdown'].message).toBe('**Stops responding** for 3 probes in a row.\n\n- **Address:** a&b.example')
    expect(sent['/html'].message).toBe(notification.body)
  }, 30_000)

  it('explains a delivery that failed', async () => {
    const result = await sendNotification(['json://127.0.0.1:1/nobody-listening'], notification)
    expect(result.ok).toBe(false)
    expect(result.detail).toMatch(/^Apprise could not deliver it: .+/)
  }, 30_000)

  it('does not call it delivered when one URL of several was no good', async () => {
    const before = received.length
    const result = await sendNotification([`${base}/good`, 'pigeon://coop'], notification)

    expect(received).toHaveLength(before + 1)
    expect(result.ok).toBe(false)
    expect(result.detail).toMatch(/^Apprise delivered it to some of the notification URLs but not all: .*pigeon/)
  }, 30_000)

  it('checks URLs without sending anything', async () => {
    const before = received.length

    expect(await checkNotifyUrls([`${base}/check`, 'discord://123456789012345678/abcDEF_token'])).toEqual({ ok: true })
    expect(await checkNotifyUrls([])).toEqual({ ok: true })

    const unknown = await checkNotifyUrls(['pigeon://coop'])
    expect(unknown.ok).toBe(false)
    expect(unknown.detail).toMatch(/^Apprise cannot use the notification URL: .*pigeon/)

    // A web address is only a service where Apprise knows whose it is.
    expect((await checkNotifyUrls(['https://hooks.example.com/x'])).ok).toBe(false)
    const mixed = await checkNotifyUrls([`${base}/check`, 'discord://missing-its-token'])
    expect(mixed.ok).toBe(false)
    expect(mixed.detail).toMatch(/^Apprise cannot use one of the notification URLs: /)

    expect(received).toHaveLength(before)
  }, 30_000)
})

describe('appriseEnvironment', () => {
  it('gives Apprise the way to the network and its URLs, and none of the app secrets', () => {
    const env = appriseEnvironment(
      { PATH: '/usr/bin', HOME: '/home/node', HTTPS_PROXY: 'http://proxy:3128', BETTER_AUTH_SECRET: 's3cret', CLEARPING_MCP_TOKEN: 'tok' } as unknown as NodeJS.ProcessEnv,
      'discord://x/y'
    )
    expect(env).toEqual({ PATH: '/usr/bin', HOME: '/home/node', HTTPS_PROXY: 'http://proxy:3128', APPRISE_URLS: 'discord://x/y' })
  })
})

describe('discordPayload', () => {
  const card = { title: 'Web is not responding', description: '**Stops responding**', fields: [{ name: 'Address', value: '`www.example.net`', inline: true }], at: new Date('2026-01-02T03:04:05Z') }
  const none = { name: null, avatarUrl: null }

  it('sends the card as an embed, coloured by what happened, pinging nobody', () => {
    expect(discordPayload({ type: 'failure' }, card, 'discord://1/token', none)).toEqual({
      allowed_mentions: { parse: [], roles: [], users: [] },
      embeds: [{
        title: 'Web is not responding',
        description: '**Stops responding**',
        color: 0xe5484d,
        fields: [{ name: 'Address', value: '`www.example.net`', inline: true }],
        timestamp: '2026-01-02T03:04:05.000Z',
        footer: { text: 'ClearPing' },
      }],
    })
    expect((discordPayload({ type: 'success' }, card, 'discord://1/token', none).embeds as Array<{ color: number }>)[0].color).toBe(0x30a46c)
  })

  it('posts as the name and picture chosen under Settings', () => {
    expect(discordPayload({ type: 'failure' }, card, 'discord://1/token', { name: 'Outage Monitor', avatarUrl: 'https://example.com/a.png' }))
      .toMatchObject({ username: 'Outage Monitor', avatar_url: 'https://example.com/a.png' })
  })

  it('pings who the URL asks for, as Apprise would have', () => {
    const payload = discordPayload({ type: 'failure' }, card, 'discord://1/token/?format=markdown&ping=<@%26123>,<@456>,@here', none)
    expect(payload.content).toBe('👉 @here <@&123> <@456>')
    expect(payload.allowed_mentions).toEqual({ parse: ['here'], roles: ['123'], users: ['456'] })
  })
})

describe('asciiJson', () => {
  it('writes anything past ASCII as an escape, and no {{ that Apprise would fill in', () => {
    const json = asciiJson({ title: '🔴 Café {{ app_id }}' })
    expect(json).toMatch(/^[\x20-\x7e]*$/)
    expect(json).not.toContain('{{')
    expect(JSON.parse(json)).toEqual({ title: '🔴 Café {{ app_id }}' })
  })
})
