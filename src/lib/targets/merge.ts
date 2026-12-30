import type { Target } from '@/types/probe';
import type { ProbeId } from '@/types/probe-agent';
import type { Database } from '../db/connection';
import { getDatabase } from '../db/open';
import { measurementKey } from './definition';
import { probeIdsOf } from './probes';

/**
 * Monitors that were set up once for each probe.
 *
 * Before a monitor could have several probes, watching a host from home and
 * from a VPS meant two monitors. Merging puts them together: one monitor, one
 * row in the sidebar, each probe's readings kept apart under it.
 */

export interface DuplicateSet {
  /** What they all measure. */
  key: string;
  monitors: Array<{ id: string; name: string; host: string; group: string; interval: number; probes: ProbeId[] }>;
  /** Their settings (packet count, port, path…) are not all the same: the kept monitor's are used. */
  settingsDiffer: boolean;
}

/**
 * Sets of monitors that measure the same thing from different probes: the
 * same address and method, with no probe in more than one. Settings such as
 * the packet count may differ (a copy made for a probe agent was often tuned
 * for it); the set says so, and the kept monitor's are used. Two that
 * share a probe are left alone, since they are not one monitor split in two.
 */
export function findDuplicateSets(targets: Target[]): DuplicateSet[] {
  const byKey = new Map<string, Target[]>();
  for (const target of targets) {
    const key = sameThingKey(target);
    byKey.set(key, [...(byKey.get(key) ?? []), target]);
  }

  const sets: DuplicateSet[] = [];
  for (const [key, group] of byKey) {
    const taken = new Set<ProbeId>();
    const chosen: Target[] = [];
    for (const target of group) {
      const probes = probeIdsOf(target);
      if (probes.some(probe => taken.has(probe))) continue;
      probes.forEach(probe => taken.add(probe));
      chosen.push(target);
    }
    if (chosen.length < 2) continue;
    sets.push({
      key,
      monitors: chosen.map(target => ({
        id: target.id,
        name: target.name,
        host: target.host,
        group: target.group ?? '',
        interval: target.interval,
        probes: probeIdsOf(target),
      })),
      settingsDiffer: new Set(chosen.map(target => measurementKey(target))).size > 1,
    });
  }
  return sets;
}

/** The address and method, without the settings measurementKey also compares. */
function sameThingKey(target: Target): string {
  return measurementKey({ ...target, probeConfig: {} }).split('|').slice(0, 3).join('|');
}

/**
 * Put the `merge` monitors into `keep`: their readings and routes, their
 * probes, and what their alerts know. Each reading keeps the probe tag it has.
 * The merged monitors are deleted. Returns how many readings moved. All of it
 * happens or none does.
 *
 * Alerts that watched a merged monitor now watch `keep`, and so every probe
 * it has: one that watched only a monitor's one probe now watches them all.
 */
export async function mergeMonitors(keep: string, merge: string[]): Promise<number> {
  const database = await getDatabase();
  return database.transaction(tx => mergeInto(tx, keep, merge.filter(id => id !== keep)));
}

async function mergeInto(database: Database, keep: string, merge: string[]): Promise<number> {
  let moved = 0;
  for (const from of merge) {
    moved += await database.run('UPDATE measurements SET target_id = ? WHERE target_id = ?', [keep, from]);
    await database.run('UPDATE hourly_readings SET target_id = ? WHERE target_id = ?', [keep, from]);
    await database.run('UPDATE daily_readings SET target_id = ? WHERE target_id = ?', [keep, from]);
    await database.run('UPDATE traceroutes SET target_id = ? WHERE target_id = ?', [keep, from]);

    await database.run(
      `INSERT INTO target_probes (target_id, probe, position, last_probe_at, resolved, added_at, removed_at)
       SELECT ?::text, probe, position + 100, last_probe_at, resolved, added_at, removed_at FROM target_probes WHERE target_id = ?
       ON CONFLICT DO NOTHING`,
      [keep, from]
    );
    // What was watching the merged monitor watches the kept one, and one that was firing stays firing.
    await database.run(
      `INSERT INTO alert_targets (alert_id, target_id, state, streak, last_fired_at, last_resolved_at)
       SELECT alert_id, ?::text, state, streak, last_fired_at, last_resolved_at FROM alert_targets WHERE target_id = ?
       ON CONFLICT DO NOTHING`,
      [keep, from]
    );
    await database.run(
      `UPDATE alert_targets SET state = 'firing'
       WHERE target_id = ? AND alert_id IN (SELECT alert_id FROM alert_targets WHERE target_id = ? AND state = 'firing')`,
      [keep, from]
    );
    await database.run(
      `INSERT INTO alert_probe_states (alert_id, target_id, probe, in_breach, streak)
       SELECT alert_id, ?::text, probe, in_breach, streak FROM alert_probe_states WHERE target_id = ?
       ON CONFLICT DO NOTHING`,
      [keep, from]
    );
    await database.run('DELETE FROM targets WHERE id = ?', [from]);
  }

  // Positions were offset to keep each probe after the kept monitor's own;
  // closed up now into 0, 1, 2 in the order they were.
  await closeUpPositions(database, keep);
  return moved;
}

async function closeUpPositions(database: Database, targetId: string): Promise<void> {
  const probes = await database.all<{ probe: string }>(
    'SELECT probe FROM target_probes WHERE target_id = ? ORDER BY (removed_at IS NOT NULL), position',
    [targetId]
  );
  for (const [position, { probe }] of probes.entries()) {
    await database.run('UPDATE target_probes SET position = ? WHERE target_id = ? AND probe = ?', [position, targetId, probe]);
  }
}
