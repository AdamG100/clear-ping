import fs from 'node:fs'
import https, { type Server } from 'node:https'
import type { AddressInfo } from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { GameQuery, ProbeResult, ProbeType } from '@/types/probe'
import { createCertificate } from '../../../probe-agent/certificate'
import { createProbeAgentServer, type ProbeAgentWork } from '../../../probe-agent/server'

/**
 * The dashboard's side of probe agents, against real probe agent servers on
 * this machine: pairing, pinning, a certificate that changes, a token that is
 * refused, and an agent that goes away and comes back.
 */

const dbFile = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'clearping-agents-')), 'test.db')
process.env.CLEARPING_DB_PATH = dbFile

const { initDatabase, closeDatabase, getDatabase } = await import('../db/open')
const { createTarget, getHeaderSecrets, getTargetById, updateTarget } = await import('../db/database')
const agents = await import('./store')
const { checkProbeAgent, connectProbeAgent, ProbeAgentUnavailableError, runProbes } = await import('./client')
const { listActivity } = await import('../security/settings-store')

const work: ProbeAgentWork = {
  probe: vi.fn(async () => [
    // Its own clock is an hour out; the dashboard's is what counts.
    { targetId: 'not-this', timestamp: new Date(Date.now() - 3_600_000), latency: 25, packetLoss: 0, jitter: 2, success: true } as ProbeResult,
  ]),
  trace: vi.fn(),
}

const servers: Server[] = []
const told: string[] = []

/** A probe agent on a free port, or on `port`, with a certificate of its own unless given one. */
async function startAgent(token: string, port = 0, certificate = createCertificate('test agent')): Promise<{ port: number; certificate: typeof certificate }> {
  const server = createProbeAgentServer({ token, ...certificate, version: '1.0.0', tools: { ping: true, traceroute: true }, work, onDashboardVersion: said => told.push(said) })
  servers.push(server)
  await new Promise<void>(resolve => server.listen(port, '127.0.0.1', resolve))
  return { port: (server.address() as AddressInfo).port, certificate }
}

async function stopAgents(): Promise<void> {
  await Promise.all(servers.splice(0).map(server => new Promise<void>(resolve => {
    server.closeAllConnections()
    server.close(() => resolve())
  })))
}

async function newAgent(name: string, port: number) {
  return agents.createProbeAgent({ name, address: '127.0.0.1', port, exposure: 'private' })
}

beforeAll(async () => {
  await initDatabase()
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

beforeEach(async () => {
  await stopAgents()
})

afterAll(async () => {
  await stopAgents()
  await closeDatabase()
  fs.rmSync(path.dirname(dbFile), { recursive: true, force: true })
})

describe('pairing with a probe agent', () => {
  it('pins the certificate it presents, and sends the token only to that', async () => {
    const { probeAgent, token } = await newAgent('Pairing', 1)
    const running = await startAgent(token)
    await agents.updateProbeAgent(probeAgent.id, { port: running.port })

    const outcome = await connectProbeAgent(probeAgent.id)
    expect(outcome).toMatchObject({ ok: true, pinned: true, info: { version: '1.0.0' } })

    const stored = (await agents.getProbeAgent(probeAgent.id))!
    expect(stored.state).toBe('online')
    expect(stored.fingerprint).toBe(outcome?.ok && outcome.fingerprint)
    expect(stored.version).toBe('1.0.0')

    // Connecting again is a test, and pins nothing new.
    expect(await connectProbeAgent(probeAgent.id)).toMatchObject({ ok: true, pinned: false })
  })

  it('says which release the dashboard is, and nothing when it is none', async () => {
    const { probeAgent, token } = await newAgent('Told', 1)
    const running = await startAgent(token)
    await agents.updateProbeAgent(probeAgent.id, { port: running.port })

    told.length = 0
    await connectProbeAgent(probeAgent.id)
    expect(told).toEqual([])
    vi.stubEnv('CLEARPING_VERSION', '2.1.0')
    try {
      await connectProbeAgent(probeAgent.id)
    } finally {
      vi.unstubAllEnvs()
    }
    expect(told).toEqual(['2.1.0'])
  })

  it('forgets a certificate it pinned when that agent refuses the token', async () => {
    const { probeAgent } = await newAgent('Wrong token', 1)
    const running = await startAgent('cpa_' + 'z'.repeat(43))
    await agents.updateProbeAgent(probeAgent.id, { port: running.port })

    expect(await connectProbeAgent(probeAgent.id)).toMatchObject({ ok: false, state: 'token-rejected' })
    const stored = (await agents.getProbeAgent(probeAgent.id))!
    expect(stored.state).toBe('token-rejected')
    expect(stored.fingerprint).toBeUndefined()
  })

  it('refuses a certificate that has changed until it is trusted, and only the one shown', async () => {
    const { probeAgent, token } = await newAgent('Changed', 1)
    const first = await startAgent(token)
    await agents.updateProbeAgent(probeAgent.id, { port: first.port })
    await connectProbeAgent(probeAgent.id)

    // The same place, a new certificate: reinstalled, or someone in between.
    await stopAgents()
    const second = await startAgent(token, first.port)

    const refused = await connectProbeAgent(probeAgent.id)
    expect(refused).toMatchObject({ ok: false, state: 'cert-changed' })
    const offered = refused && !refused.ok ? refused.offeredFingerprint : undefined
    expect(offered).toBeTruthy()
    expect((await agents.getProbeAgent(probeAgent.id))!.offeredFingerprint).toBe(offered)

    // Health checks say the same, and take no reading.
    const connection = (await agents.getProbeAgentConnection(probeAgent.id))!
    expect(await checkProbeAgent(connection)).toBe('cert-changed')

    const trusted = await connectProbeAgent(probeAgent.id, { trustOffered: true })
    expect(trusted).toMatchObject({ ok: true, pinned: true })
    expect((await agents.getProbeAgent(probeAgent.id))!.fingerprint).toBe(offered)
    expect(second.certificate.cert).toBeTruthy()
  })
})

describe('keeping the connection to a probe agent', () => {
  const reading = (probeAgentId: string) =>
    runProbes({ id: 'target-1', host: 'example.com', probeType: 'ping', ipVersion: 'auto', probeConfig: {}, probeAgentId })

  async function paired(name: string) {
    const { probeAgent, token } = await newAgent(name, 1)
    const running = await startAgent(token)
    await agents.updateProbeAgent(probeAgent.id, { port: running.port })
    await connectProbeAgent(probeAgent.id)
    return { id: probeAgent.id, server: servers[servers.length - 1] }
  }

  it('takes reading after reading over one handshake', async () => {
    const { id, server } = await paired('One handshake')
    let handshakes = 0
    server.on('secureConnection', () => handshakes++)

    for (let i = 0; i < 3; i++) expect(await reading(id)).toHaveLength(1)
    expect(handshakes).toBe(0)
  })

  it('makes another, and says nothing of it, when the agent has closed the one it kept', async () => {
    const { id, server } = await paired('Closed')
    const asked = vi.mocked(work.probe).mock.calls.length
    vi.mocked(work.probe).mockImplementationOnce(async () => {
      server.closeAllConnections()
      return []
    })

    expect(await reading(id)).toHaveLength(1)
    expect(vi.mocked(work.probe).mock.calls.length).toBe(asked + 2)
    expect((await agents.getProbeAgent(id))!.state).toBe('online')
  })

  it('holds a kept connection to the certificate that was pinned, not just to its chain', async () => {
    const { id } = await paired('Pinned')
    const stored = (await agents.getProbeAgentConnection(id))!
    // Another record of the same agent, pinned to something it does not present.
    await agents.pinProbeAgentCertificate(id, stored.certPem!, 'AA:BB')
    await expect(reading(id)).rejects.toMatchObject({ state: 'cert-changed' })
  })

  it('still says when the agent has really gone', async () => {
    const { id } = await paired('Gone')
    await stopAgents()
    await expect(reading(id)).rejects.toBeInstanceOf(ProbeAgentUnavailableError)
  })

  it('checks the certificate afresh on a new connection, however many came before', async () => {
    const { probeAgent, token } = await newAgent('Replaced', 1)
    const first = await startAgent(token)
    await agents.updateProbeAgent(probeAgent.id, { port: first.port })
    await connectProbeAgent(probeAgent.id)
    await reading(probeAgent.id)

    await stopAgents()
    await startAgent(token, first.port)
    await expect(reading(probeAgent.id)).rejects.toMatchObject({ state: 'cert-changed' })
  })
})

describe('taking readings through a probe agent', () => {
  it('says to update a probe agent that does not know the kind of monitor, as one from before ARP does not', async () => {
    const { probeAgent, token } = await newAgent('Older', 1)
    const running = await startAgent(token)
    await agents.updateProbeAgent(probeAgent.id, { port: running.port })
    await connectProbeAgent(probeAgent.id)

    // What a probe agent from before ARP makes of an ARP monitor: a probe type it does not know.
    const probeType = 'smtp' as ProbeType
    await expect(runProbes({ id: 'target-arp', host: '192.168.1.20', probeType, ipVersion: 'auto', probeConfig: {}, probeAgentId: probeAgent.id }))
      .rejects.toThrow(/too old for this kind of monitor/)
    // And a game query it does not know, as one from before the UDP echo does not know that.
    const gameQuery = 'hologram' as GameQuery
    await expect(runProbes({ id: 'target-echo', host: '192.0.2.1', probeType: 'game', ipVersion: 'auto', probeConfig: { port: 7770, gameQuery }, probeAgentId: probeAgent.id }))
      .rejects.toThrow(/too old for this kind of monitor/)
  })

  it('says in its readings that a probe agent is too old for an API monitor, rather than leaving the settings out', async () => {
    const { probeAgent, token } = await newAgent('Version 1', 1)
    const running = await startAgent(token)
    await agents.updateProbeAgent(probeAgent.id, { port: running.port })
    await connectProbeAgent(probeAgent.id)
    // What one from before API monitors told the dashboard.
    const database = await getDatabase()
    await database.run('UPDATE probe_agents SET protocol = 1 WHERE id = ?', [probeAgent.id])

    vi.mocked(work.probe).mockClear()
    const api = { id: 'old-api', host: 'api.example.com', probeType: 'http' as const, ipVersion: 'auto' as const, probeAgentId: probeAgent.id }
    const [reading] = await runProbes({ ...api, probeConfig: { method: 'POST', jsonChecks: [{ path: 'ok', operator: 'exists' }] } })
    expect(reading).toMatchObject({ success: false, targetId: 'old-api', probe: probeAgent.id })
    expect(reading.errorMessage).toBe("Probe agent Version 1 is too old for this monitor's settings. Update the probe agent")
    expect(work.probe).not.toHaveBeenCalled()

    // A web page is what it always did, and is still asked.
    const [page] = await runProbes({ ...api, probeConfig: { scheme: 'https', path: '/' } })
    expect(page.success).toBe(true)
    expect(work.probe).toHaveBeenCalledTimes(1)
  })

  it('says in its readings that a probe agent from before SSL certificate monitors is too old for one', async () => {
    const { probeAgent, token } = await newAgent('Version 2 old', 1)
    const running = await startAgent(token)
    await agents.updateProbeAgent(probeAgent.id, { port: running.port })
    await connectProbeAgent(probeAgent.id)
    const database = await getDatabase()
    await database.run('UPDATE probe_agents SET protocol = 2 WHERE id = ?', [probeAgent.id])

    vi.mocked(work.probe).mockClear()
    const [reading] = await runProbes({ id: 'old-ssl', host: 'example.com', probeType: 'ssl', ipVersion: 'auto', probeConfig: { port: 443 }, probeAgentId: probeAgent.id })
    expect(reading).toMatchObject({ success: false, targetId: 'old-ssl', errorMessage: 'Probe agent Version 2 old is too old for SSL certificate monitors. Update the probe agent' })
    expect(work.probe).not.toHaveBeenCalled()
  })

  it("sends the values of a monitor's headers to its probe agent, and keeps them out of what is stored", async () => {
    const { probeAgent, token } = await newAgent('Version 2', 1)
    const running = await startAgent(token)
    await agents.updateProbeAgent(probeAgent.id, { port: running.port })
    await connectProbeAgent(probeAgent.id)

    const created = await createTarget({
      id: 'secret-api', name: 'API', host: 'api.example.com', probeType: 'http', interval: 60, status: 'active', probeAgentId: probeAgent.id,
      probeConfig: { method: 'POST', headers: [{ name: 'Authorization', value: 'Bearer s3cret' }] },
    })
    expect(JSON.stringify(created)).not.toContain('s3cret')
    expect(JSON.stringify(await getTargetById('secret-api'))).not.toContain('s3cret')

    vi.mocked(work.probe).mockClear()
    await runProbes(created)
    const sent = vi.mocked(work.probe).mock.calls[0][0]
    expect(sent.probeConfig?.headers).toEqual([{ name: 'Authorization', value: 'Bearer s3cret' }])
    expect(sent.probeConfig?.method).toBe('POST')
  })

  it('says a header has no value rather than sending it empty', async () => {
    const created = await createTarget({
      id: 'no-value', name: 'Imported', host: 'api.example.com', probeType: 'http', interval: 60, status: 'active',
      probeConfig: { headers: [{ name: 'X-Api-Key' }] },
    })
    const [reading] = await runProbes(created)
    expect(reading).toMatchObject({ success: false, errorMessage: 'The header X-Api-Key has no value. Edit the monitor and enter it' })
  })

  it("keeps a header's value when the monitor is saved without it, and drops it with the header", async () => {
    const created = await createTarget({
      id: 'edited', name: 'Edited', host: 'api.example.com', probeType: 'http', interval: 60, status: 'active',
      probeConfig: { headers: [{ name: 'X-One', value: 'one' }, { name: 'X-Two', value: 'two' }] },
    })
    await updateTarget(created.id, { probeConfig: { headers: [{ name: 'X-One' }, { name: 'X-Three', value: 'three' }] } })
    expect([...(await getHeaderSecrets(created.id))].sort()).toEqual([['x-one', 'one'], ['x-three', 'three']])
    await updateTarget(created.id, { probeConfig: { scheme: 'https' } })
    expect((await getHeaderSecrets(created.id)).size).toBe(0)
  })

  it('does not send stored header values to a new address unless they are given again', async () => {
    const headers = [{ name: 'Authorization' }]
    const created = await createTarget({
      id: 'moved', name: 'Moved', host: 'api.example.com', probeType: 'http', interval: 60, status: 'active',
      probeConfig: { scheme: 'https', headers: [{ name: 'Authorization', value: 'Bearer s3cret' }] },
    })

    // Saved again as it was: the value stays.
    await updateTarget(created.id, { host: 'api.example.com', probeConfig: { scheme: 'https', headers } })
    expect((await getHeaderSecrets(created.id)).size).toBe(1)

    // A plain-HTTP or other-port version of the same host is somewhere else.
    await updateTarget(created.id, { probeConfig: { scheme: 'http', headers } })
    expect((await getHeaderSecrets(created.id)).size).toBe(0)

    await updateTarget(created.id, { probeConfig: { scheme: 'https', headers: [{ name: 'Authorization', value: 'Bearer s3cret' }] } })
    await updateTarget(created.id, { host: 'collector.example.net', probeConfig: { scheme: 'https', headers } })
    expect((await getHeaderSecrets(created.id)).size).toBe(0)

    // Given again with the new address: kept.
    await updateTarget(created.id, { host: 'api.example.org', probeConfig: { scheme: 'https', headers: [{ name: 'Authorization', value: 'Bearer new' }] } })
    expect([...(await getHeaderSecrets(created.id))]).toEqual([['authorization', 'Bearer new']])

    await updateTarget(created.id, { host: 'collector.example.net' })
    expect((await getHeaderSecrets(created.id)).size).toBe(0)
  })

  it('does not send a stored Spamhaus key to another DNS server unless it is given again', async () => {
    const created = await createTarget({
      id: 'lists', name: 'Lists', host: '192.0.2.10', probeType: 'blacklist', interval: 3600, status: 'active',
      probeConfig: { resolver: '192.0.2.53', headers: [{ name: 'dqs-key', value: 'abcdef123456' }] },
    })
    await updateTarget(created.id, { probeConfig: { resolver: '192.0.2.53', checkHours: 12, headers: [{ name: 'dqs-key' }] } })
    expect((await getHeaderSecrets(created.id)).size).toBe(1)

    await updateTarget(created.id, { probeConfig: { resolver: '198.51.100.53', headers: [{ name: 'dqs-key' }] } })
    expect((await getHeaderSecrets(created.id)).size).toBe(0)
    const [reading] = await runProbes((await getTargetById(created.id))!)
    expect(reading.errorMessage).toBe('The Spamhaus DQS key has no value. Edit the monitor and enter it')

    await updateTarget(created.id, { probeConfig: { headers: [{ name: 'dqs-key', value: 'fedcba654321' }] } })
    expect([...(await getHeaderSecrets(created.id))]).toEqual([['dqs-key', 'fedcba654321']])
  })

  it('stops reading a reply that is far too long, and says so', async () => {
    const { probeAgent, token } = await newAgent('Endless', 1)
    const running = await startAgent(token)
    await agents.updateProbeAgent(probeAgent.id, { port: running.port })
    await connectProbeAgent(probeAgent.id)

    // The same certificate, with something else behind it that never stops talking.
    await stopAgents()
    let sent = 0
    const endless = https.createServer({ key: running.certificate.key, cert: running.certificate.cert }, (_request, response) => {
      const more = () => {
        while (!response.destroyed && sent < 64 * 1024 * 1024) {
          sent += 64 * 1024
          if (!response.write(Buffer.alloc(64 * 1024, 0x20))) { response.once('drain', more); return }
        }
      }
      response.on('error', () => {})
      more()
    })
    servers.push(endless)
    await new Promise<void>(resolve => endless.listen(running.port, '127.0.0.1', resolve))

    await createTarget({ id: 'endless', name: 'Endless', host: '192.0.2.77', probeType: 'ping', interval: 60, status: 'active', probeAgentId: probeAgent.id })
    await expect(runProbes((await getTargetById('endless'))!)).rejects.toThrow('Its reply was too long')
    expect(sent).toBeLessThan(32 * 1024 * 1024)
  })

  it('stamps them with the dashboard’s clock and the target they are for', async () => {
    const { probeAgent, token } = await newAgent('Readings', 1)
    const running = await startAgent(token)
    await agents.updateProbeAgent(probeAgent.id, { port: running.port })
    await connectProbeAgent(probeAgent.id)

    const before = Date.now()
    const [result] = await runProbes({ id: 'target-1', host: 'example.com', probeType: 'ping', ipVersion: 'auto', probeConfig: {}, probeAgentId: probeAgent.id })
    expect(result.targetId).toBe('target-1')
    expect(result.latency).toBe(25)
    expect(result.timestamp).toBeInstanceOf(Date)
    expect(result.timestamp.getTime()).toBeGreaterThanOrEqual(before)
  })

  it('records an outage when it goes, takes no readings meanwhile, and closes it when it is back', async () => {
    const { probeAgent, token } = await newAgent('Comes and goes', 1)
    const running = await startAgent(token)
    await agents.updateProbeAgent(probeAgent.id, { port: running.port })
    await connectProbeAgent(probeAgent.id)
    await createTarget({ id: 'remote', name: 'Remote', host: 'example.com', probeType: 'ping', interval: 60, status: 'active', probeAgentId: probeAgent.id })

    await stopAgents()
    const gone = (await agents.getProbeAgentConnection(probeAgent.id))!
    // Silent for less than the time it is given: still counted as working, and no outage.
    expect(await checkProbeAgent(gone)).toBe('online')
    expect(await agents.currentOutageStart(probeAgent.id)).toBeNull()
    // Silent for longer than that: offline.
    const database = await getDatabase()
    await database.run('UPDATE probe_agents SET last_seen_at = ? WHERE id = ?', [Date.now() - 10 * 60_000, probeAgent.id])
    expect(await checkProbeAgent((await agents.getProbeAgentConnection(probeAgent.id))!)).toBe('offline')
    expect(await agents.currentOutageStart(probeAgent.id)).not.toBeNull()

    vi.mocked(work.probe).mockClear()
    await expect(
      runProbes({ id: 'remote', host: 'example.com', probeType: 'ping', ipVersion: 'auto', probeConfig: {}, probeAgentId: probeAgent.id })
    ).rejects.toBeInstanceOf(ProbeAgentUnavailableError)
    expect(work.probe).not.toHaveBeenCalled()

    // Asked again while still down: one outage, not two.
    await checkProbeAgent((await agents.getProbeAgentConnection(probeAgent.id))!)
    expect(await agents.probeAgentOutages(probeAgent.id, 0, Date.now() + 1000)).toHaveLength(1)

    await startAgent(token, running.port, running.certificate)
    expect(await checkProbeAgent((await agents.getProbeAgentConnection(probeAgent.id))!)).toBe('online')
    const [outage] = await agents.probeAgentOutages(probeAgent.id, 0, Date.now() + 1000)
    expect(outage.end).not.toBeNull()

    const record = (await listActivity(20)).filter(entry => entry.detail?.startsWith('Comes and goes')).map(entry => entry.action)
    expect(record).toEqual(['probe-agent.online', 'probe-agent.offline'])
  })

  it('names no targets for a probe agent that does not exist', async () => {
    await expect(agents.targetsUsingProbeAgent('nobody')).resolves.toEqual([])
  })
})

describe('removing a probe agent', () => {
  it('names the targets still probed from it', async () => {
    const { probeAgent } = await newAgent('In use', 1)
    await createTarget({ id: 'in-use', name: 'Kept target', host: 'example.org', probeType: 'ping', interval: 60, status: 'active', probeAgentId: probeAgent.id })
    expect(await agents.targetsUsingProbeAgent(probeAgent.id)).toEqual(['Kept target'])
    expect((await agents.getProbeAgent(probeAgent.id))!.targetCount).toBe(1)
  })
})
