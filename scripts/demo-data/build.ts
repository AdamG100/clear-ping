/**
 * Make the demo database the guides' screenshots are taken from.
 *
 *   npx tsx scripts/demo-data/build.ts <path of the database to make>
 *
 * Any file already there is replaced. It goes through the dashboard's own
 * database code, so it stays in step with the migrations, and everything in it
 * is made up (see monitors.ts). The readings end at the moment this runs, so
 * the database is made just before it is looked at.
 */

import fs from 'node:fs'
import path from 'node:path'
import { DEMO_ACCOUNTS, DEMO_ALERTS, DEMO_MONITORS, DEMO_PASSWORD, DEMO_PROBE_AGENTS } from './monitors'
import { readingsFor } from './readings'

const target = process.argv[2]
if (!target) {
  console.error('Usage: tsx scripts/demo-data/build.ts <path of the database to make>')
  process.exit(1)
}

const databaseFile = path.resolve(target)
for (const file of [databaseFile, `${databaseFile}-wal`, `${databaseFile}-shm`]) fs.rmSync(file, { force: true })
fs.mkdirSync(path.dirname(databaseFile), { recursive: true })
process.env.CLEARPING_DB_PATH = databaseFile

async function main() {
  // After the path is set: the database code reads it when it opens.
  const { closeDatabase, createTarget, getDatabase, initDatabase, saveGroupOrders, storeMeasurements } = await import('../../src/lib/db/database')
  const { createProbeAgent, pinProbeAgentCertificate, setProbeAgentState } = await import('../../src/lib/probe-agents/store')
  const { createAlert } = await import('../../src/lib/alerts/store')
  const { noteHeartbeat } = await import('../../src/lib/heartbeat/store')
  const { setSecuritySettings } = await import('../../src/lib/security/settings-store')
  const { createUser } = await import('../../src/lib/security/store')
  const { PROBE_AGENT_PROTOCOL } = await import('../../src/lib/probe-agents/protocol')

  const now = Date.now()
  const database = await initDatabase()
  const run = (sql: string, params: unknown[] = []) =>
    new Promise<void>((resolve, reject) => database.run(sql, params, error => (error ? reject(error) : resolve())))

  // Probe agents: two answering, one that went quiet a few hours ago.
  const agentIds: Record<string, string> = { local: 'local' }
  for (const agent of DEMO_PROBE_AGENTS) {
    const { probeAgent } = await createProbeAgent({ name: agent.name, address: agent.address, port: agent.port, exposure: agent.exposure })
    agentIds[agent.key] = probeAgent.id
    await pinProbeAgentCertificate(probeAgent.id, '-----BEGIN CERTIFICATE-----\nZGVtbw==\n-----END CERTIFICATE-----\n', 'ab12'.repeat(16))
    const info = { version: '1.2.3', protocol: PROBE_AGENT_PROTOCOL, hostname: agent.hostname, platform: agent.platform.split(' ')[0], arch: agent.platform.split(' ')[1], tools: { ping: true, traceroute: true, arping: true } }
    await setProbeAgentState(probeAgent.id, 'online', { info })
    if (agent.online) continue
    const lastSeen = now - agent.lastSeenMinutesAgo * 60_000
    await run('UPDATE probe_agents SET last_seen_at = ? WHERE id = ?', [lastSeen, probeAgent.id])
    await setProbeAgentState(probeAgent.id, 'offline', { error: 'connect ETIMEDOUT' })
    await run('UPDATE probe_agent_outages SET started_at = ? WHERE probe_agent_id = ?', [lastSeen, probeAgent.id])
  }

  // Monitors and their readings.
  const targetIds: Record<string, string> = {}
  const sortWithin = new Map<string, number>()
  for (const monitor of DEMO_MONITORS) {
    const id = `demo-${monitor.key}`
    targetIds[monitor.key] = id
    const sortOrder = sortWithin.get(monitor.group) ?? 0
    sortWithin.set(monitor.group, sortOrder + 1)
    const probes = monitor.probes.map((probe, position) => ({ id: agentIds[probe], position }))
    await createTarget({
      id,
      name: monitor.name,
      host: monitor.host,
      probeType: monitor.probeType,
      interval: monitor.interval,
      status: 'active',
      group: monitor.group,
      sortOrder,
      ipVersion: 'auto',
      probeConfig: Object.keys(monitor.config).length > 0 ? monitor.config : undefined,
      probeAgentId: probes[0].id === 'local' ? null : probes[0].id,
      probes,
    })

    for (const probe of monitor.probes) {
      const agent = DEMO_PROBE_AGENTS.find(each => each.key === probe)
      // One that has gone quiet took nothing since.
      const until = agent && !agent.online ? now - agent.lastSeenMinutesAgo * 60_000 : Infinity
      const readings = readingsFor(monitor, probe, now)
        .filter(reading => reading.timestamp.getTime() <= until)
        .map(reading => ({ ...reading, id: `${reading.id}`, targetId: id, probe: agentIds[probe] }))
      for (let from = 0; from < readings.length; from += 400) await storeMeasurements(readings.slice(from, from + 400))
    }

    if (monitor.probeType === 'heartbeat') {
      const [rows] = await new Promise<{ ts: number }[][]>((resolve, reject) =>
        database.all(`SELECT MAX(timestamp) AS ts FROM measurements WHERE target_id = ? AND success = 1`, [id], (error, found) => (error ? reject(error) : resolve([found as { ts: number }[]])))
      )
      await noteHeartbeat(id, { pingAt: rows[0]?.ts ?? now })
    }
  }

  // Groups are listed in the order made, with the parents first.
  const groups = [...new Set(DEMO_MONITORS.filter(monitor => monitor.group).flatMap(monitor => monitor.group.split('/').map((_, depth, parts) => parts.slice(0, depth + 1).join('/'))))]
  const ranked = ['Home', 'Office', 'Game servers', 'Certificates and domains', 'Cron jobs']
  await saveGroupOrders(groups.map(group => ({ groupName: group, sortOrder: Math.max(0, ranked.indexOf(group.split('/')[0])) * 10 + group.split('/').length })))

  // Alerts, one of them firing.
  for (const alert of DEMO_ALERTS) {
    const created = await createAlert({
      name: alert.name,
      metric: alert.metric,
      threshold: alert.threshold,
      consecutiveProbes: alert.consecutiveProbes,
      notifyUrls: alert.notifyUrls,
      targetIds: alert.monitors.map(key => targetIds[key]),
    })
    for (const key of alert.firing) {
      const monitor = DEMO_MONITORS.find(each => each.key === key)!
      const since = now - (monitor.downMinutes ?? 30) * 60_000 + 6 * 60_000
      await run(`UPDATE alert_targets SET state = 'firing', streak = 20, last_fired_at = ? WHERE alert_id = ? AND target_id = ?`, [since, created.id, targetIds[key]])
      await run(
        `INSERT OR REPLACE INTO alert_probe_states (alert_id, target_id, probe, in_breach, streak, memory) VALUES (?, ?, 'local', 1, 20, ?)`,
        [created.id, targetIds[key], JSON.stringify({ since, at: now, held: [], recent: [] })]
      )
    }
    // One that has fired before and cleared, so the history is not empty.
    if (alert.firing.length === 0) {
      await run(`UPDATE alert_targets SET last_fired_at = ?, last_resolved_at = ? WHERE alert_id = ? AND target_id = ?`, [now - 6 * 3_600_000, now - 5.8 * 3_600_000, created.id, targetIds[alert.monitors[1] ?? alert.monitors[0]]])
    }
  }

  // Accounts, and sign-in turned on, so no page opens under a banner that says it is off.
  for (const account of DEMO_ACCOUNTS) await createUser(account.username, DEMO_PASSWORD, account.role)
  // When each last signed in, so the accounts page is not all "never".
  const lastSeen: Record<string, number> = { sam: 26 * 3_600_000, jo: 5 * 86_400_000, kim: 9 * 86_400_000 }
  for (const [username, ago] of Object.entries(lastSeen)) {
    await run('UPDATE "user" SET lastLoginAt = ? WHERE username = ?', [now - ago, username])
  }
  await setSecuritySettings({ loginRequired: true })

  await closeDatabase()
  console.log(`Demo database written to ${databaseFile}: ${DEMO_MONITORS.length} monitors, ${DEMO_PROBE_AGENTS.length} probe agents, ${DEMO_ALERTS.length} alerts, ${DEMO_ACCOUNTS.length} accounts`)
}

main().catch(error => {
  console.error(error)
  process.exit(1)
})
