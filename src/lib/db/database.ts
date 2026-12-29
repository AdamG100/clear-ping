import { Target, TargetProbe, ProbeMeasurement, TargetStatistics, GroupOrder, LatestMeasurement, FamilyReading, ProbeReading, BucketedMeasurement, SparklinePoint, IpVersion, ProbeType, ProbeConfig, AddressFamily, DnsResolverReading, ProbeDetails } from '@/types/probe';
import { FAMILY_LABEL, isDualStack } from '../probes/host';
import { groupWithAncestors, isWithinGroup, normalizeGroupPath, parentGroup, rebaseGroupPath } from '../targets/group-path';
import type { Database } from './connection';
import { getDatabase } from './open';
import { retention } from './retention';
import { joinBuckets, joinStatistics, reachesSummaries, spreads, summariseBefore, summaryBuckets, summaryStatistics, SUMMARY_MS, WITHIN_BANDS, type BucketRow, type StatisticsRow } from './summaries';
import { LOCAL_PROBE, type ProbeId } from '@/types/probe-agent';
import { agentIdOf, probeIdsOf, probeOf } from '../targets/probes';
import { splitSecrets, type SplitConfig } from '../targets/secrets';
import { newToken, tokenHash } from '../security/secrets';
import { LOSS_READINGS_IN_A_ROW, sustainedLoss as sustainedLossOf, type LossReading } from '../targets/sustained-loss';

// Database row types
interface TargetRow {
  id: string;
  name: string;
  host: string;
  probe_type: ProbeType;
  interval: number;
  status: 'active' | 'paused' | 'error';
  group_name?: string;
  sort_order: number;
  ip_version: IpVersion | null;
  resolved_address: string | null;
  probe_config: string | null;
  probe_agent_id: string | null;
  created_at: number;
  updated_at: number;
}

/**
 * Read a JSON column. A value that will not parse is treated as absent: one
 * damaged row must not make every target unreadable.
 */
function parseJson<T>(value: string | null | undefined): T | undefined {
  if (!value) return undefined;
  try {
    return JSON.parse(value) as T;
  } catch {
    return undefined;
  }
}

/** Write a JSON column, storing nothing at all for an empty object. */
function toJson(value: object | undefined | null): string | null {
  if (!value) return null;
  const json = JSON.stringify(value);
  return json === '{}' ? null : json;
}

interface TargetProbeRow {
  target_id: string;
  probe: string;
  position: number;
  resolved: string | null;
  removed_at: number | null;
}

function probesFromRows(rows: TargetProbeRow[]): Map<string, TargetProbe[]> {
  const byTarget = new Map<string, TargetProbe[]>();
  for (const row of rows) {
    const resolved = parseJson<Record<string, string>>(row.resolved);
    const probe: TargetProbe = {
      id: row.probe,
      position: row.position,
      ...(resolved ? { resolved: { ...(resolved['4'] ? { 4: resolved['4'] } : {}), ...(resolved['6'] ? { 6: resolved['6'] } : {}) } } : {}),
      ...(row.removed_at !== null ? { former: true } : {}),
    };
    const list = byTarget.get(row.target_id) ?? [];
    list.push(probe);
    byTarget.set(row.target_id, list);
  }
  // Active ones first, in the order they were chosen; then the former ones.
  for (const list of byTarget.values()) {
    list.sort((a, b) => Number(!!a.former) - Number(!!b.former) || a.position - b.position);
  }
  return byTarget;
}

/** Every probe of the given monitors (or of all), active and former. */
async function loadProbes(database: Database, targetId?: string): Promise<Map<string, TargetProbe[]>> {
  const rows = await database.all<TargetProbeRow>(`SELECT target_id, probe, position, resolved, removed_at FROM target_probes ${targetId ? 'WHERE target_id = ?' : ''}`,
    targetId ? [targetId] : []
  );
  return probesFromRows(rows);
}

function targetFromRow(r: TargetRow, probes?: TargetProbe[]): Target {
  return {
    id: r.id,
    name: r.name,
    host: r.host,
    probeType: r.probe_type,
    interval: r.interval,
    status: r.status,
    group: r.group_name,
    sortOrder: r.sort_order ?? 0,
    ipVersion: r.ip_version ?? 'auto',
    resolvedAddress: r.resolved_address ?? undefined,
    probeConfig: parseJson(r.probe_config),
    probeAgentId: r.probe_agent_id ?? null,
    // A monitor with no row of its own (made by an older image) is measured
    // from its one probe agent, which `probesOf` reads from the field above.
    ...(probes && probes.length > 0 ? { probes } : {}),
    createdAt: new Date(r.created_at),
    updatedAt: new Date(r.updated_at),
  };
}

interface GroupOrderRow {
  group_name: string;
  sort_order: number;
}

interface MeasurementRow {
  id: string;
  target_id: string;
  timestamp: number;
  latency: number | null;
  packet_loss: number;
  jitter: number | null;
  success: number;
  error_message: string | null;
  family: number | null;
  probe?: string;
}

/** A stored family, or undefined for a row written before it was recorded. */
function familyFromRow(value: number | null): AddressFamily | undefined {
  return value === 4 || value === 6 ? value : undefined;
}

/**
 * Which of a monitor's readings a query covers: one address family, one probe,
 * or (left out) every one. A monitor that is not split by either has nothing
 * to leave out.
 */
export interface ReadingScope {
  family?: AddressFamily;
  probe?: ProbeId;
}

/** Restrict a measurements query to a scope. */
function readingFilter(scope: ReadingScope = {}): { clause: string; params: (number | string)[] } {
  const clauses: string[] = [];
  const params: (number | string)[] = [];
  if (scope.probe) {
    clauses.push('AND probe = ?');
    params.push(scope.probe);
  } else {
    // Every probe there are readings from, so that they are found by the same index: it has the probe before the time.
    clauses.push('AND (target_id, probe) IN (SELECT tp.target_id, tp.probe FROM target_probes tp)');
  }
  if (scope.family) {
    clauses.push('AND family = ?');
    params.push(scope.family);
  }
  return { clause: clauses.join(' '), params };
}

/**
 * Create a new target
 */
export async function createTarget(target: Omit<Target, 'createdAt' | 'updatedAt'>): Promise<Target> {
  const database = await getDatabase();
  const now = Date.now();
  const group = normalizeGroupPath(target.group);

  // A target named into a group nobody has made yet makes it.
  await keepGroup(database, group);

  // The probes it is measured from, primary first; the column an older image
  // reads holds the primary one.
  const probeIds = probeIdsOf(target);
  const primaryAgent = agentIdOf(probeIds[0]);

  // What is secret in the settings is kept apart, and never comes back out.
  const secrets = splitSecrets(target.probeConfig);
  await database.run(`INSERT INTO targets (id, name, host, probe_type, interval, status, group_name, sort_order, ip_version, probe_config, probe_agent_id, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [target.id, target.name, target.host, target.probeType, target.interval, target.status, group, target.sortOrder ?? 0, target.ipVersion ?? 'auto', toJson(target.probeConfig === undefined ? undefined : secrets.config), primaryAgent, now, now]
  );
  await keepSecrets(database, target.id, secrets);
  if (target.probeType === 'heartbeat') await ensureHeartbeatRow(database, target.id);
  for (const [position, probe] of probeIds.entries()) {
    await database.run('INSERT INTO target_probes (target_id, probe, position, added_at) VALUES (?, ?, ?, ?)',
      [target.id, probe, position, now]
    );
  }
  return {
    ...target,
    ...(target.probeConfig === undefined ? {} : { probeConfig: secrets.config }),
    group: group || undefined,
    probeAgentId: primaryAgent,
    probes: probeIds.map((id, position) => ({ id, position })),
    createdAt: new Date(now),
    updatedAt: new Date(now),
  };
}

/**
 * Set the probes a monitor is measured from, primary first.
 *
 * One taken off is kept as a former probe, so its readings still show until
 * they age out, and ticking it again picks its history up where it left off.
 * Its alert states go at once: a probe that no longer measures the monitor
 * cannot hold an alert open. If the primary probe changes, the address stored
 * for the monitor described the old one and goes too.
 */
export async function setTargetProbes(targetId: string, probes: ProbeId[]): Promise<boolean> {
  const database = await getDatabase();
  const [row] = await database.all<Pick<TargetRow, 'probe_agent_id'>>('SELECT probe_agent_id FROM targets WHERE id = ?', [targetId]);
  if (!row || probes.length === 0) return false;

  const now = Date.now();
  const primaryChanged = probeOf(row.probe_agent_id) !== probes[0];
  await database.transaction(async tx => {
    for (const [position, probe] of probes.entries()) {
      await tx.run(`INSERT INTO target_probes (target_id, probe, position, added_at) VALUES (?, ?, ?, ?)
         ON CONFLICT(target_id, probe) DO UPDATE SET position = excluded.position, removed_at = NULL`,
        [targetId, probe, position, now]
      );
    }
    const kept = probes.map(() => '?').join(', ');
    await tx.run(`UPDATE target_probes SET removed_at = ?, position = position + 1000
       WHERE target_id = ? AND removed_at IS NULL AND probe NOT IN (${kept})`,
      [now, targetId, ...probes]
    );
    await tx.run(`DELETE FROM alert_probe_states WHERE target_id = ? AND probe NOT IN (${kept})`, [targetId, ...probes]);
    await tx.run(`UPDATE targets SET probe_agent_id = ?, updated_at = ?${primaryChanged ? ', resolved_address = NULL' : ''} WHERE id = ?`,
      [agentIdOf(probes[0]), now, targetId]
    );
  });
  return true;
}

/**
 * Get all targets
 */
export async function getAllTargets(): Promise<Target[]> {
  const database = await getDatabase();

  const [rows, probes] = await Promise.all([
    database.all<TargetRow>('SELECT * FROM targets ORDER BY sort_order ASC, name ASC'),
    loadProbes(database),
  ]);
  return rows.map(row => targetFromRow(row, probes.get(row.id)));
}

/**
 * Get a single target by ID
 */
export async function getTargetById(id: string): Promise<Target | null> {
  const database = await getDatabase();

  const [row] = await database.all<TargetRow>('SELECT * FROM targets WHERE id = ?', [id]);
  if (!row) return null;
  return targetFromRow(row, (await loadProbes(database, id)).get(id));
}

/**
 * Update a target
 */
export async function updateTarget(id: string, updates: Partial<Target>): Promise<boolean> {
  const database = await getDatabase();
  const now = Date.now();

  const fields: string[] = [];
  const values: (string | number | null)[] = [];

  if (updates.name !== undefined) {
    fields.push('name = ?');
    values.push(updates.name);
  }
  if (updates.host !== undefined) {
    fields.push('host = ?');
    values.push(updates.host);
  }
  if (updates.probeType !== undefined) {
    fields.push('probe_type = ?');
    values.push(updates.probeType);
  }
  if (updates.interval !== undefined) {
    fields.push('interval = ?');
    values.push(updates.interval);
  }
  if (updates.status !== undefined) {
    fields.push('status = ?');
    values.push(updates.status);
  }
  if (updates.group !== undefined) {
    fields.push('group_name = ?');
    values.push(normalizeGroupPath(updates.group));
  }
  if (updates.sortOrder !== undefined) {
    fields.push('sort_order = ?');
    values.push(updates.sortOrder);
  }
  if (updates.ipVersion !== undefined) {
    fields.push('ip_version = ?');
    values.push(updates.ipVersion);
  }
  let secrets: SplitConfig | undefined;
  if (updates.probeConfig !== undefined) {
    secrets = splitSecrets(updates.probeConfig);
    fields.push('probe_config = ?');
    values.push(toJson(secrets.config));
  }
  // Where it is measured from: a list, or the one probe agent an older client
  // sends, which then is the whole list. Kept apart from the fields above,
  // since the probes are a table of their own.
  const probeChange =
    updates.probes !== undefined ? probeIdsOf(updates)
    : updates.probeAgentId !== undefined ? [probeOf(updates.probeAgentId)]
    : undefined;

  // The stored address describes what the old host resolved to. Once the host
  // or its address family changes it describes nothing, and showing it until
  // the next probe would label the target with somewhere it no longer points.
  // (Its primary probe changing does the same, which setTargetProbes sees to.)
  if (updates.host !== undefined || updates.ipVersion !== undefined || updates.probeType !== undefined) {
    fields.push('resolved_address = NULL');
  }

  if (fields.length === 0 && !probeChange) return false;

  // Header values were given for one address. Pointing the monitor somewhere
  // else (or making it another kind) without giving them again must not send
  // them there: someone who may edit monitors but was never shown the values
  // could otherwise collect them on a server of their own.
  let movesAway = false;
  if (updates.host !== undefined || updates.probeType !== undefined || updates.probeConfig !== undefined) {
    const [before] = await database.all<{ host: string; probe_type: string; probe_config: string | null }>('SELECT host, probe_type, probe_config FROM targets WHERE id = ?', [id]);
    if (before) {
      const was = (before.probe_config ? JSON.parse(before.probe_config) : {}) as ProbeConfig;
      const next = updates.probeConfig;
      movesAway =
        (updates.host !== undefined && updates.host !== before.host) ||
        (updates.probeType !== undefined && updates.probeType !== before.probe_type) ||
        (next !== undefined && ((next.scheme ?? null) !== (was.scheme ?? null) || (next.port ?? null) !== (was.port ?? null)));
    }
  }

  if (updates.group !== undefined) await keepGroup(database, updates.group);

  let changed = false;
  if (fields.length > 0) {
    fields.push('updated_at = ?');
    values.push(now);
    values.push(id);

    // Nothing touched is how callers tell an update from one of a target that does not exist.
    changed = (await database.run(`UPDATE targets SET ${fields.join(', ')} WHERE id = ?`, values)) > 0;
  }
  if (changed && movesAway) await forgetSecretsNotGiven(database, id, secrets?.values ?? new Map());
  if (secrets && changed) await keepSecrets(database, id, secrets);
  if (updates.probeType === 'heartbeat' && changed) await ensureHeartbeatRow(database, id);
  if (probeChange) changed = (await setTargetProbes(id, probeChange)) || changed;
  return changed;
}

/** A cron job monitor's token, made once. (Read and changed in heartbeat/store.ts.) */
async function ensureHeartbeatRow(database: Database, targetId: string): Promise<void> {
  const token = newToken('hb_');
  await database.run('INSERT INTO heartbeats (target_id, token, token_hash, created_at) VALUES (?, ?, ?, ?) ON CONFLICT DO NOTHING', [targetId, token, tokenHash(token), Date.now()]);
}

/**
 * Hold a monitor's secret values: the ones just given, and the ones it already
 * has for headers it still sends. A header given without a value keeps what it
 * had; one that is no longer in the settings loses it.
 */
async function keepSecrets(database: Database, targetId: string, secrets: SplitConfig): Promise<void> {
  for (const [name, value] of secrets.values) {
    await database.run(`INSERT INTO target_secrets (target_id, kind, name, value) VALUES (?, 'header', ?, ?)
       ON CONFLICT(target_id, kind, name) DO UPDATE SET value = excluded.value`,
      [targetId, name, value]
    );
  }
  const kept = secrets.names.map(() => '?').join(', ');
  await database.run(`DELETE FROM target_secrets WHERE target_id = ? AND kind = 'header'${secrets.names.length > 0 ? ` AND name NOT IN (${kept})` : ''}`,
    [targetId, ...secrets.names]
  );
}

/** Drop every stored header value of a monitor but the ones given again just now. */
async function forgetSecretsNotGiven(database: Database, targetId: string, given: ReadonlyMap<string, string>): Promise<void> {
  const names = [...given.keys()];
  const kept = names.map(() => '?').join(', ');
  await database.run(`DELETE FROM target_secrets WHERE target_id = ? AND kind = 'header'${names.length > 0 ? ` AND name NOT IN (${kept})` : ''}`,
    [targetId, ...names]
  );
}

/** A monitor's header values by name, in lower case: what is put back into its settings when a reading is taken. */
export async function getHeaderSecrets(targetId: string): Promise<Map<string, string>> {
  const database = await getDatabase();
  const rows = await database.all<{ name: string; value: string }>(`SELECT name, value FROM target_secrets WHERE target_id = ? AND kind = 'header'`, [targetId]);
  return new Map(rows.map(row => [row.name, row.value]));
}

/** Delete a target and everything recorded for it. */
export async function deleteTarget(id: string): Promise<boolean> {
  return (await deleteTargets([id])) > 0;
}

/**
 * Delete several targets, each with everything recorded for it, which goes
 * with it by the tables' own rules. Returns how many there were to delete: an
 * id that is not a target's is passed over.
 */
export async function deleteTargets(ids: string[]): Promise<number> {
  const database = await getDatabase();
  let deleted = 0;
  for (const id of ids) deleted += await database.run('DELETE FROM targets WHERE id = ?', [id]);
  return deleted;
}

/**
 * Record the address a domain target's latest probe resolved to.
 */
export async function setResolvedAddress(id: string, address: string): Promise<void> {
  const database = await getDatabase();

  await database.run('UPDATE targets SET resolved_address = ? WHERE id = ?', [address, id]);
}

const INSERT_MEASUREMENT = `
  INSERT INTO measurements (target_id, timestamp, latency, latency_min, latency_max, latency_p10, latency_p25, latency_p50, latency_p75, latency_p90, packet_loss, jitter, success, error_message, details, family, probe)
  VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
`;

function measurementParams(measurement: ProbeMeasurement & { packetLoss?: number }) {
  return [
    measurement.targetId,
    measurement.timestamp.getTime(),
    measurement.latency,
    measurement.minLatency ?? null,
    measurement.maxLatency ?? null,
    measurement.p10Latency ?? null,
    measurement.p25Latency ?? null,
    measurement.p50Latency ?? null,
    measurement.p75Latency ?? null,
    measurement.p90Latency ?? null,
    measurement.packetLoss ?? 0,
    measurement.jitter,
    measurement.success ? 1 : 0,
    measurement.errorMessage || null,
    toJson(measurement.details),
    measurement.family ?? null,
    measurement.probe ?? LOCAL_PROBE,
  ];
}

export async function storeMeasurement(measurement: ProbeMeasurement & { packetLoss?: number }): Promise<void> {
  const database = await getDatabase();

  await database.run(INSERT_MEASUREMENT, measurementParams(measurement));
}

/**
 * Store multiple measurements
 */
export async function storeMeasurements(measurements: ProbeMeasurement[]): Promise<void> {
  const database = await getDatabase();

  await Promise.all(measurements.map(item => database.run(INSERT_MEASUREMENT, measurementParams(item))));
}

/**
 * Get measurements for a target within a time range
 */
export async function getMeasurements(
  targetId: string,
  startTime: Date,
  endTime: Date,
  scope: ReadingScope = {}
): Promise<ProbeMeasurement[]> {
  const database = await getDatabase();
  const only = readingFilter(scope);

  const rows = await database.all<MeasurementRow>(
    `SELECT * FROM measurements
     WHERE target_id = ? AND timestamp >= ? AND timestamp <= ? ${only.clause}
     ORDER BY timestamp ASC`,
    [targetId, startTime.getTime(), endTime.getTime(), ...only.params]
  );
  return rows.map(r => ({
    targetId: r.target_id,
    timestamp: new Date(r.timestamp),
    latency: r.latency,
    packetLoss: r.packet_loss,
    jitter: r.jitter,
    success: r.success === 1,
    errorMessage: r.error_message || undefined,
    family: familyFromRow(r.family),
    probe: r.probe ?? LOCAL_PROBE,
  }));
}

/** A probe as the search for incidents reads it, with the family it was taken over. */
export interface StoredReading {
  timestamp: number;
  latency: number | null;
  packetLoss: number;
  success: boolean;
  errorMessage?: string;
  family?: AddressFamily;
}

/**
 * A target's probes over a period, oldest first, with only what says whether
 * each one worked. A month of a target probed every minute is tens of
 * thousands of rows, read here for every target a report covers, so the
 * columns a chart needs and this does not are left where they are.
 */
export async function getProbeReadings(targetId: string, startTime: Date, endTime: Date, scope: ReadingScope = {}): Promise<StoredReading[]> {
  const database = await getDatabase();
  const only = readingFilter(scope);

  const rows = await database.all<Pick<MeasurementRow, 'timestamp' | 'latency' | 'packet_loss' | 'success' | 'error_message' | 'family'>>(
    // What went wrong is looked up only for the few it did for. The rest is
    // answered from the index, without a visit to the table for every reading.
    `SELECT timestamp, latency, packet_loss, success, family,
       CASE WHEN success = 0 THEN (
         SELECT error_message FROM measurements e
         WHERE e.target_id = m.target_id AND e.probe = m.probe AND e.timestamp = m.timestamp
           AND e.family IS NOT DISTINCT FROM m.family AND e.success = 0 LIMIT 1
       ) END AS error_message
     FROM measurements m
     WHERE target_id = ? AND timestamp >= ? AND timestamp <= ? ${only.clause}
     ORDER BY timestamp ASC`,
    [targetId, startTime.getTime(), endTime.getTime(), ...only.params]
  );

  return rows.map(row => ({
    timestamp: row.timestamp,
    latency: row.latency,
    packetLoss: row.packet_loss,
    success: row.success === 1,
    errorMessage: row.error_message || undefined,
    family: familyFromRow(row.family),
  }));
}

/**
 * Which of some targets have been probed and never once answered, in all the
 * readings kept. Asked only of the few targets it matters for: one that has
 * answered stops being read at its first answer, but one that never has is
 * read to the end.
 */
export async function getNeverAnswered(targetIds: string[], probe?: ProbeId): Promise<Set<string>> {
  if (targetIds.length === 0) return new Set();
  const database = await getDatabase();
  // From one probe when asked: a server can answer one place and not another.
  const from = probe ? 'AND m.probe = ?' : '';
  const rows = await database.all<{ id: string }>(`SELECT t.id FROM targets t
     WHERE t.id IN (${targetIds.map(() => '?').join(', ')})
       AND EXISTS (SELECT 1 FROM measurements m WHERE m.target_id = t.id ${from})
       AND NOT EXISTS (SELECT 1 FROM measurements m WHERE m.target_id = t.id AND m.success = 1 ${from})`,
    probe ? [...targetIds, probe, probe] : targetIds
  );
  return new Set(rows.map(row => row.id));
}

/**
 * For each of some targets over a period, how many probes it had and when it
 * lost anything: what one target's loss is held against, to see whether the
 * others lost packets at the same moments. Only the moments of loss are read.
 */
export async function getLossMoments(
  targetIds: string[],
  startTime: Date,
  endTime: Date,
  /** Only readings taken from this probe: the others' losses are a different path's. */
  probe?: ProbeId
): Promise<Map<string, { probes: number; affected: number[] }>> {
  const moments = new Map(targetIds.map(id => [id, { probes: 0, affected: [] as number[] }]));
  if (targetIds.length === 0) return moments;

  const database = await getDatabase();
  const ids = targetIds.map(() => '?').join(', ');
  const only = readingFilter({ probe });
  const window = [...targetIds, startTime.getTime(), endTime.getTime(), ...only.params];

  const [counts, lost] = await Promise.all([
    database.all<{ target_id: string; probes: number }>(`SELECT target_id, COUNT(*) AS probes FROM measurements
       WHERE target_id IN (${ids}) AND timestamp >= ? AND timestamp <= ? ${only.clause}
       GROUP BY target_id`,
      window
    ),
    database.all<{ target_id: string; timestamp: number }>(`SELECT target_id, timestamp FROM measurements
       WHERE target_id IN (${ids}) AND timestamp >= ? AND timestamp <= ? ${only.clause} AND (success = 0 OR packet_loss > 0)
       ORDER BY timestamp ASC`,
      window
    ),
  ]);

  for (const row of counts) moments.get(row.target_id)!.probes = row.probes;
  for (const row of lost) moments.get(row.target_id)!.affected.push(row.timestamp);
  return moments;
}

/**
 * Get target statistics for a time range.
 *
 * Packet loss is the mean of the per-probe `packet_loss` column, not the share
 * of probes that failed outright. Those are different quantities: a path that
 * drops half its packets on every probe has 50% loss and 100% uptime, and only
 * the former tells you the path is degraded. `uptime` reports the second
 * quantity separately.
 *
 * Pass a `family` for a target probed over both: its IPv4 and IPv6 readings
 * are two paths, and one set of statistics over the pair describes neither.
 * The same goes for a `probe` of a monitor measured from several.
 */
export async function getTargetStatistics(
  targetId: string,
  startTime: Date,
  endTime: Date,
  scope: ReadingScope = {}
): Promise<TargetStatistics | null> {
  const database = await getDatabase();
  const only = readingFilter(scope);
  const window = [targetId, startTime.getTime(), endTime.getTime(), ...only.params];

  const start = startTime.getTime();
  const end = endTime.getTime();
  const ofReadings = database.get<StatisticsRow>(
    `SELECT
       COUNT(*) as total,
       COUNT(latency) as answered,
       AVG(latency) as avg_latency,
       MIN(COALESCE(latency_min, latency)) as min_latency,
       MAX(COALESCE(latency_max, latency)) as max_latency,
       AVG(jitter) as avg_jitter,
       MIN(jitter) as min_jitter,
       MAX(jitter) as max_jitter,
       AVG(COALESCE(packet_loss, 0)) as avg_loss,
       MIN(COALESCE(packet_loss, 0)) as min_loss,
       MAX(COALESCE(packet_loss, 0)) as max_loss,
       COUNT(*) FILTER (WHERE success = 0) as failures,
       COUNT(*) FILTER (WHERE success = 1 AND packet_loss > 0) as lossy,
       MAX(timestamp) as last_probe,
       -- Worked out where the readings are: a long period has too many of them to send over and sort here.
       percentile_cont(ARRAY[0.1, 0.5, 0.9]) WITHIN GROUP (ORDER BY latency) as latency_spread,
       percentile_cont(ARRAY[0.1, 0.5, 0.9]) WITHIN GROUP (ORDER BY jitter) as jitter_spread,
       ARRAY[${WITHIN_BANDS}] as within
     FROM measurements
     WHERE target_id = ? AND timestamp >= ? AND timestamp <= ? ${only.clause}`,
    window
  );
  const [found, further] = await Promise.all([ofReadings, reachesSummaries(database, [targetId], start, end)]);
  const aggregates = further
    ? joinStatistics(found, ...(await Promise.all([summaryStatistics(database, targetId, start, end, scope), spreads(database, targetId, start, end, scope, only)])))
    : found;

  if (!aggregates || aggregates.total === 0) return null;

  const total = aggregates.total;
  const [latencyP10, medianLatency, latencyP90] = aggregates.latency_spread ?? [null, null, null];
  const [jitterP10, medianJitter, jitterP90] = aggregates.jitter_spread ?? [null, null, null];
  const lossBands = [...aggregates.within, total].map((within, band, all) => within - (all[band - 1] ?? 0));

  return {
    targetId,
    sampleCount: total,
    avgLatency: aggregates.avg_latency,
    minLatency: aggregates.min_latency,
    maxLatency: aggregates.max_latency,
    medianLatency,
    latencyP10,
    latencyP90,
    packetLoss: aggregates.avg_loss ?? 0,
    minPacketLoss: aggregates.min_loss ?? 0,
    maxPacketLoss: aggregates.max_loss ?? 0,
    uptime: ((total - aggregates.failures) / total) * 100,
    lossyProbes: aggregates.lossy,
    failedProbes: aggregates.failures,
    lossBands,
    lastProbe: aggregates.last_probe !== null ? new Date(aggregates.last_probe) : null,
    jitter: aggregates.avg_jitter,
    minJitter: aggregates.min_jitter,
    maxJitter: aggregates.max_jitter,
    medianJitter,
    jitterP10,
    jitterP90,
  };
}

interface LatestRow {
  target_id: string;
  probe: string;
  family: number | null;
  timestamp: number;
  packet_loss: number | null;
  latency: number | null;
  success: number;
  error_message: string | null;
  details: string | null;
  host: string;
  ip_version: IpVersion | null;
}

function readingFromRow(r: LatestRow): FamilyReading {
  return {
    targetId: r.target_id,
    timestamp: new Date(r.timestamp),
    packetLoss: r.packet_loss ?? 0,
    latency: r.latency,
    success: r.success === 1,
    errorMessage: r.error_message ?? undefined,
    details: parseJson(r.details),
  };
}

/**
 * The newest IPv4 and IPv6 readings of a dual-stack target, as one.
 *
 * Reachable if either family is, with the loss of the worse one: a target
 * whose IPv6 has gone while IPv4 carries on is not down, but it is not fine
 * either, and reporting only the family that works would hide the failure
 * the second probe exists to catch.
 */
function combineFamilies(byFamily: Partial<Record<AddressFamily, FamilyReading>>): LatestMeasurement {
  const families = ([4, 6] as const).filter(family => byFamily[family]);
  const readings = families.map(family => byFamily[family]!);
  const newest = readings.reduce((a, b) => (b.timestamp > a.timestamp ? b : a));
  const reachable = readings.find(reading => reading.success);
  const failures = families
    .filter(family => !byFamily[family]!.success && byFamily[family]!.errorMessage)
    .map(family => `${FAMILY_LABEL[family]}: ${byFamily[family]!.errorMessage}`);

  return {
    targetId: newest.targetId,
    timestamp: newest.timestamp,
    packetLoss: Math.max(...readings.map(reading => reading.packetLoss)),
    latency: reachable?.latency ?? null,
    success: !!reachable,
    errorMessage: failures.length > 0 ? failures.join('; ') : undefined,
    details: (reachable ?? newest).details,
    byFamily,
  };
}

/**
 * Get the most recent measurement for every target.
 *
 * Returns success and timestamp alongside loss so callers can tell "reachable
 * with 40% loss" from "unreachable" and from "no data yet" — the sidebar needs
 * all three. Joined against `targets` so measurements orphaned by an old
 * delete never resurrect a target in the UI.
 *
 * A target probed over both families gets the newest reading of each, and a
 * summary of the pair (see combineFamilies).
 */
export async function getLatestMeasurementForAllTargets(): Promise<Record<string, LatestMeasurement>> {
  const database = await getDatabase();

  // The newest reading of each family of each probe of each target is one
  // lookup through idx_measurements_newest, however much history there is.
  const newestOf = (family: string) => `
    SELECT tp.target_id, tp.probe, m.*, t.host, t.ip_version
    FROM target_probes tp
    JOIN targets t ON t.id = tp.target_id
    CROSS JOIN LATERAL (
      SELECT family, timestamp, packet_loss, latency, success, error_message, details FROM measurements
      WHERE target_id = tp.target_id AND probe = tp.probe AND family ${family}
      ORDER BY family, timestamp DESC LIMIT 1
    ) m
    WHERE tp.removed_at IS NULL`;

  const [rows, probes, recentLoss] = await Promise.all([
    database.all<LatestRow>(
      `${newestOf('IS NULL')} UNION ALL ${newestOf('= 4')} UNION ALL ${newestOf('= 6')}
       ORDER BY timestamp DESC`
    ),
    loadProbes(database),
    getRecentLossReadings(database),
  ]);

  // Newest first, so the first row seen for a probe of a target (or for one
  // family of it) is the one to keep.
  const newest = new Map<string, Map<ProbeId, LatestRow>>();
  const perFamily = new Map<string, Map<ProbeId, Partial<Record<AddressFamily, FamilyReading>>>>();

  for (const row of rows) {
    const ofTarget = newest.get(row.target_id) ?? new Map<ProbeId, LatestRow>();
    if (!ofTarget.has(row.probe)) ofTarget.set(row.probe, row);
    newest.set(row.target_id, ofTarget);

    const family = familyFromRow(row.family);
    if (family && isDualStack(row.host, row.ip_version ?? 'auto')) {
      const ofProbes = perFamily.get(row.target_id) ?? new Map<ProbeId, Partial<Record<AddressFamily, FamilyReading>>>();
      const readings = ofProbes.get(row.probe) ?? {};
      readings[family] ??= readingFromRow(row);
      ofProbes.set(row.probe, readings);
      perFamily.set(row.target_id, ofProbes);
    }
  }

  const map: Record<string, LatestMeasurement> = {};
  for (const [targetId, ofTarget] of newest) {
    const wanted = (probes.get(targetId) ?? []).filter(probe => !probe.former).map(probe => probe.id);
    const readings = new Map<ProbeId, ProbeReading>();
    for (const [probe, row] of ofTarget) {
      const byFamily = perFamily.get(targetId)?.get(probe);
      readings.set(probe, byFamily ? combineFamilies(byFamily) : readingFromRow(row));
    }
    // One probe: the reading as it always was. Several: each one's, and the
    // monitor's as the best of them (see combineProbes).
    map[targetId] = wanted.length > 1
      ? combineProbes(readings, wanted)
      : [...readings.values()][0];
    map[targetId].sustainedLoss = sustainedLossOf(recentLoss.get(targetId) ?? []);
  }

  return map;
}

/**
 * The last few readings of each family of each probe of each target, for the
 * rule that makes a monitor degraded. One lookup for each, through the same
 * index as the newest reading.
 */
async function getRecentLossReadings(database: Database): Promise<Map<string, LossReading[]>> {
  const recentOf = (family: string) => `
    SELECT tp.target_id, tp.probe, m.*
    FROM target_probes tp
    CROSS JOIN LATERAL (
      SELECT family, timestamp, packet_loss, success FROM measurements
      WHERE target_id = tp.target_id AND probe = tp.probe AND family ${family}
      ORDER BY family, timestamp DESC LIMIT ${LOSS_READINGS_IN_A_ROW}
    ) m
    WHERE tp.removed_at IS NULL`;

  const rows = await database.all<Pick<LatestRow, 'target_id' | 'probe' | 'family' | 'timestamp' | 'packet_loss' | 'success'>>(
    `${recentOf('IS NULL')} UNION ALL ${recentOf('= 4')} UNION ALL ${recentOf('= 6')}`
  );

  const byTarget = new Map<string, LossReading[]>();
  for (const row of rows) {
    const list = byTarget.get(row.target_id) ?? [];
    list.push({ probe: row.probe, family: row.family, timestamp: row.timestamp, packetLoss: row.packet_loss ?? 0, success: row.success === 1 });
    byTarget.set(row.target_id, list);
  }
  return byTarget;
}

/**
 * The newest readings of a monitor measured from several probes, as one.
 *
 * Reachable if any probe reaches it, with the loss of the worst, as for the
 * two families of a dual-stack target: a monitor one probe cannot reach while
 * another can is not down, but it is not fine either. `order` is the monitor's
 * probes, primary first, which decides whose latency stands for the whole.
 * Which probes fail and what they said is in `byProbe`, for the page to name.
 */
export function combineProbes(byProbe: Map<ProbeId, ProbeReading>, order: ProbeId[]): LatestMeasurement {
  const known = order.filter(probe => byProbe.has(probe));
  // A probe that has been taken off still has readings; it stands for nothing.
  const readings = known.length > 0 ? known.map(probe => byProbe.get(probe)!) : [...byProbe.values()];
  const newest = readings.reduce((a, b) => (b.timestamp > a.timestamp ? b : a));
  const reachable = readings.find(reading => reading.success);

  return {
    targetId: newest.targetId,
    timestamp: newest.timestamp,
    packetLoss: Math.max(...readings.map(reading => reading.packetLoss)),
    latency: reachable?.latency ?? null,
    success: !!reachable,
    errorMessage: reachable ? undefined : readings.find(reading => reading.errorMessage)?.errorMessage,
    details: (reachable ?? newest).details,
    byFamily: reachable?.byFamily ?? newest.byFamily,
    byProbe: Object.fromEntries(byProbe),
  };
}

/**
 * Get group ordering
 */
export async function getGroupOrders(): Promise<GroupOrder[]> {
  const database = await getDatabase();

  const rows = await database.all<GroupOrderRow>('SELECT * FROM group_orders ORDER BY sort_order ASC');
  return rows.map(row => ({ groupName: row.group_name, sortOrder: row.sort_order }));
}

/**
 * Save group ordering (upsert all at once)
 */
export async function saveGroupOrders(orders: GroupOrder[]): Promise<void> {
  const database = await getDatabase();

  for (const order of orders) await saveGroupOrder(database, order);
}

async function saveGroupOrder(database: Database, order: GroupOrder): Promise<void> {
  await database.run(
    'INSERT INTO group_orders (group_name, sort_order) VALUES (?, ?) ON CONFLICT (group_name) DO UPDATE SET sort_order = excluded.sort_order',
    [normalizeGroupPath(order.groupName), order.sortOrder]
  );
}

/**
 * Enter a group among those that exist, along with each group it sits inside.
 * Entering one that is already there changes nothing.
 */
async function keepGroup(database: Database, group: string | null | undefined): Promise<void> {
  for (const path of groupWithAncestors(normalizeGroupPath(group))) {
    await database.run('INSERT INTO target_groups (group_name) VALUES (?) ON CONFLICT DO NOTHING', [path]);
  }
}

/**
 * Every group there is, as paths, whether or not anything is in it.
 *
 * A group lasts until it is deleted. It used to exist only through the
 * targets in it, which meant it could not be made first and filled later, and
 * that moving its last target out quietly took the group with it.
 */
export async function getGroups(): Promise<string[]> {
  const database = await getDatabase();
  const rows = await database.all<{ group_name: string }>('SELECT group_name FROM target_groups ORDER BY group_name');
  return rows.map(row => row.group_name);
}

/**
 * Make a group, with nothing in it. Any group in its path that does not exist
 * yet is made too. Returns the path as it is stored, or an empty one if there
 * was no name in what was given.
 */
export async function createGroup(group: string): Promise<string> {
  const database = await getDatabase();
  const path = normalizeGroupPath(group);
  await keepGroup(database, path);
  return path;
}

/**
 * Rewrite the front of every path at or under `source`, on targets and in the
 * list of groups alike. An empty `destination` is the top level. Runs inside
 * the caller's transaction.
 */
async function rebaseGroups(
  database: Database,
  source: string,
  destination: string
): Promise<{ targetsMoved: number; found: boolean }> {
  // Matched here rather than with LIKE: a group name may hold `%` or `_`.
  const inUse = (await database.all<{ group_name: string }>('SELECT DISTINCT group_name FROM targets'))
    .map(row => row.group_name)
    .filter(group => group && isWithinGroup(group, source));

  let targetsMoved = 0;
  for (const group of inUse) {
    targetsMoved += await database.run('UPDATE targets SET group_name = ?, updated_at = ? WHERE group_name = ?', [
      rebaseGroupPath(group, source, destination),
      Date.now(),
      group,
    ]);
  }

  const kept = (await database.all<{ group_name: string }>('SELECT group_name FROM target_groups'))
    .map(row => row.group_name)
    .filter(group => isWithinGroup(group, source));
  // All taken out before any is put back: one group's new path may be
  // another's old one.
  for (const group of kept) {
    await database.run('DELETE FROM target_groups WHERE group_name = ?', [group]);
  }
  for (const group of kept) {
    await keepGroup(database, rebaseGroupPath(group, source, destination));
  }

  return { targetsMoved, found: inUse.length > 0 || kept.length > 0 };
}

/**
 * Measure every target in a group, and in the groups inside it, from the same
 * probes, primary first. Returns how many targets changed. One already
 * measured from exactly those is left as it is.
 */
export async function setGroupProbes(group: string, probes: ProbeId[]): Promise<number> {
  const database = await getDatabase();
  const source = normalizeGroupPath(group);
  if (!source || probes.length === 0) return 0;

  const [rows, listed] = await Promise.all([
    database.all<{ id: string; probe_agent_id: string | null; group_name: string | null }>('SELECT id, probe_agent_id, group_name FROM targets'
    ),
    loadProbes(database),
  ]);
  const ids = rows
    .filter(row => {
      if (!row.group_name || !isWithinGroup(row.group_name, source)) return false;
      const now = probeIdsOf({ probes: listed.get(row.id), probeAgentId: row.probe_agent_id });
      return now.length !== probes.length || now.some((probe, index) => probe !== probes[index]);
    })
    .map(row => row.id);

  for (const id of ids) await setTargetProbes(id, probes);
  return ids.length;
}

/**
 * Change some probes of every monitor in a group, and in the groups inside it,
 * leaving the rest of each one's probes as they are: `add` go on every monitor
 * that lacks them (last, so no monitor's primary probe changes), `remove` come
 * off every monitor that has them. A probe in neither is left alone, so one
 * that only some of the monitors have stays on just those.
 *
 * All or nothing: if any monitor would be left with no probe, nothing changes
 * and those monitors are named, since one measured from nowhere takes no
 * readings.
 */
export async function changeGroupProbes(
  group: string,
  change: { add: ProbeId[]; remove: ProbeId[] }
): Promise<{ ok: true; updated: number } | { ok: false; emptied: string[] }> {
  const database = await getDatabase();
  const source = normalizeGroupPath(group);
  if (!source) return { ok: true, updated: 0 };
  const remove = new Set(change.remove.filter(probe => !change.add.includes(probe)));

  const [rows, listed] = await Promise.all([
    database.all<{ id: string; name: string; probe_agent_id: string | null; group_name: string | null }>('SELECT id, name, probe_agent_id, group_name FROM targets'
    ),
    loadProbes(database),
  ]);
  const planned: { id: string; probes: ProbeId[] }[] = [];
  const emptied: string[] = [];
  for (const row of rows) {
    if (!row.group_name || !isWithinGroup(row.group_name, source)) continue;
    const now = probeIdsOf({ probes: listed.get(row.id), probeAgentId: row.probe_agent_id });
    const kept = now.filter(probe => !remove.has(probe));
    const next = [...kept, ...change.add.filter(probe => !kept.includes(probe))];
    if (next.length === 0) emptied.push(row.name);
    else if (next.length !== now.length || next.some((probe, index) => probe !== now[index])) planned.push({ id: row.id, probes: next });
  }
  if (emptied.length > 0) return { ok: false, emptied };

  let updated = 0;
  for (const { id, probes } of planned) if (await setTargetProbes(id, probes)) updated++;
  return { ok: true, updated };
}

/**
 * Add a probe to monitors, keeping the probes each already has (it goes last,
 * so no monitor's primary probe changes): every monitor, or those in `group`
 * and the groups inside it. Returns how many monitors gained it.
 */
export async function addProbeToMonitors(probe: ProbeId, scope: { group?: string } = {}): Promise<number> {
  const database = await getDatabase();
  const within = scope.group ? normalizeGroupPath(scope.group) : '';
  const [rows, listed] = await Promise.all([
    database.all<{ id: string; probe_agent_id: string | null; group_name: string | null }>('SELECT id, probe_agent_id, group_name FROM targets'),
    loadProbes(database),
  ]);
  let added = 0;
  for (const row of rows) {
    if (within && (!row.group_name || !isWithinGroup(row.group_name, within))) continue;
    const now = probeIdsOf({ probes: listed.get(row.id), probeAgentId: row.probe_agent_id });
    if (now.includes(probe)) continue;
    if (await setTargetProbes(row.id, [...now, probe])) added++;
  }
  return added;
}

/**
 * Rename a group, or move it inside another, taking everything beneath it
 * along. Returns how many targets ended up somewhere new.
 *
 * Where a group sits is the front of its path, so this rewrites that front on
 * everything under `from`. Moving onto a group that already exists merges the
 * two.
 */
export async function moveGroup(from: string, to: string): Promise<number> {
  const database = await getDatabase();
  const source = normalizeGroupPath(from);
  const destination = normalizeGroupPath(to);
  if (!source || !destination || source === destination) return 0;
  if (isWithinGroup(destination, source)) {
    throw new Error('A group cannot be moved inside itself');
  }

  return database.transaction(async tx => {
    return moveGroupRows(tx, source, destination);
  });
}

/** The rewriting of moveGroup, inside the caller's transaction. */
async function moveGroupRows(database: Database, source: string, destination: string): Promise<number> {
  const { targetsMoved: moved } = await rebaseGroups(database, source, destination);

  // Saved positions follow their groups. The one for the group that moved is
  // only carried over if it is still among the same neighbours: a position
  // among one set of siblings means nothing among another.
  const sameParent = parentGroup(source) === parentGroup(destination);
  const orders = (await database.all<GroupOrderRow>('SELECT * FROM group_orders'))
    .filter(order => isWithinGroup(order.group_name, source));
  for (const order of orders) {
    await database.run('DELETE FROM group_orders WHERE group_name = ?', [order.group_name]);
    if (order.group_name === source && !sameParent) continue;
    await database.run('INSERT INTO group_orders (group_name, sort_order) VALUES (?, ?) ON CONFLICT DO NOTHING', [
      rebaseGroupPath(order.group_name, source, destination),
      order.sort_order,
    ]);
  }
  return moved;
}

/** Whether a group of this path is there: kept, or holding a monitor, or with one inside it. */
async function groupExists(database: Database, group: string): Promise<boolean> {
  const kept = await database.all<{ group_name: string }>('SELECT group_name FROM target_groups');
  if (kept.some(row => isWithinGroup(row.group_name, group))) return true;
  const used = await database.all<{ group_name: string }>('SELECT DISTINCT group_name FROM targets');
  return used.some(row => !!row.group_name && isWithinGroup(row.group_name, group));
}

export interface TreeArrangement {
  groupMove?: { from: string; to: string };
  movedMonitor?: { id: string; group: string };
  groupOrders: GroupOrder[];
  monitorOrders: { id: string; sortOrder: number; group?: string }[];
}

/**
 * What one drop on the Monitors page changes, all or nothing: a group moved
 * (with every monitor and group under it), a monitor moved into another group,
 * and the new order of the level it landed in. Returns `name-clash` without
 * changing anything where the group's destination already has one of that name.
 */
export async function arrangeTree(arrangement: TreeArrangement): Promise<'ok' | 'name-clash'> {
  const database = await getDatabase();
  const move = arrangement.groupMove
    ? { from: normalizeGroupPath(arrangement.groupMove.from), to: normalizeGroupPath(arrangement.groupMove.to) }
    : null;
  if (move && (!move.from || !move.to || isWithinGroup(move.to, move.from))) {
    throw new Error('A group cannot be moved inside itself');
  }

  return database.transaction(async tx => {
    if (move && move.from !== move.to) {
      if (await groupExists(tx, move.to)) {
        return 'name-clash';
      }
      await moveGroupRows(tx, move.from, move.to);
    }
    if (arrangement.movedMonitor) await keepGroup(tx, arrangement.movedMonitor.group);

    for (const order of arrangement.groupOrders) await saveGroupOrder(tx, order);
    for (const order of arrangement.monitorOrders) {
      if (order.group === undefined) {
        await tx.run('UPDATE targets SET sort_order = ? WHERE id = ?', [order.sortOrder, order.id]);
      } else {
        await tx.run('UPDATE targets SET sort_order = ?, group_name = ?, updated_at = ? WHERE id = ?', [
          order.sortOrder,
          normalizeGroupPath(order.group),
          Date.now(),
          order.id,
        ]);
      }
    }
    return 'ok';
  });
}

/**
 * Delete a group and keep what was in it. Its targets, and the groups inside
 * it, move up to the group it sat in, or to the top level if it sat in none.
 * Returns whether there was such a group.
 *
 * Only the group goes. Taking the targets with it would take their whole
 * history, and that is what deleting a target is for.
 */
export async function deleteGroup(group: string): Promise<boolean> {
  const database = await getDatabase();
  const source = normalizeGroupPath(group);
  if (!source) return false;

  return database.transaction(async tx => {
    // Moving everything up one level leaves the group's own entry sitting on
    // its parent's path, which is how the group itself comes to be gone.
    const { found } = await rebaseGroups(tx, source, parentGroup(source));

    // Positions are not carried: they were among the groups inside this one,
    // and mean nothing among the neighbours those groups have now.
    const orders = (await tx.all<GroupOrderRow>('SELECT * FROM group_orders'))
      .filter(order => isWithinGroup(order.group_name, source));
    for (const order of orders) {
      await tx.run('DELETE FROM group_orders WHERE group_name = ?', [order.group_name]);
    }
    return found;
  });
}

/**
 * Delete groups chosen to go, with every group inside them, once there is no
 * target left anywhere in them. One that still has a target, which happens
 * when one was added to it meanwhile, is kept with everything in it. Returns
 * the groups that went, those inside included.
 */
export async function deleteEmptyGroups(groups: string[]): Promise<string[]> {
  const database = await getDatabase();

  const chosen = [...new Set(groups.map(normalizeGroupPath).filter(Boolean))];
  if (chosen.length === 0) return [];

  const inUse = (await database.all<{ group_name: string }>('SELECT DISTINCT group_name FROM targets'))
    .map(row => row.group_name)
    .filter(Boolean);
  const empty = chosen.filter(group => !inUse.some(used => isWithinGroup(used, group)));
  if (empty.length === 0) return [];

  const within = (rows: { group_name: string }[]) =>
    rows.map(row => row.group_name).filter(name => empty.some(group => isWithinGroup(name, group)));
  const kept = within(await database.all<{ group_name: string }>('SELECT group_name FROM target_groups'));
  const ordered = within(await database.all<{ group_name: string }>('SELECT group_name FROM group_orders'));

  await database.transaction(async tx => {
    for (const group of kept) await tx.run('DELETE FROM target_groups WHERE group_name = ?', [group]);
    for (const group of ordered) await tx.run('DELETE FROM group_orders WHERE group_name = ?', [group]);
  });
  return [...new Set([...empty, ...kept])];
}

/**
 * Remove the groups that deleting targets left empty. Given the groups the
 * deleted targets were in, it takes away each of those, and each group they
 * sat inside, that now has no target anywhere beneath it.
 *
 * Only those groups are looked at: an empty group somebody made and has not
 * filled yet is not touched. A group is kept for as long as one of its
 * subgroups is, so the tree is never left with a gap in it. Returns the groups
 * that went.
 */
export async function pruneEmptyGroups(groups: string[]): Promise<string[]> {
  const database = await getDatabase();

  const candidates = new Set(groups.flatMap(group => groupWithAncestors(normalizeGroupPath(group))));
  if (candidates.size === 0) return [];

  const inUse = (await database.all<{ group_name: string }>('SELECT DISTINCT group_name FROM targets'))
    .map(row => row.group_name)
    .filter(Boolean);
  const kept = (await database.all<{ group_name: string }>('SELECT group_name FROM target_groups'))
    .map(row => row.group_name);

  const prune = new Set([...candidates].filter(group => !inUse.some(used => isWithinGroup(used, group))));

  // A group with a subgroup that is staying stays too, and so does every group
  // above it; going round again until nothing more is put back.
  for (let changed = true; changed; ) {
    changed = false;
    for (const group of [...prune]) {
      if (kept.some(other => other !== group && isWithinGroup(other, group) && !prune.has(other))) {
        prune.delete(group);
        changed = true;
      }
    }
  }
  if (prune.size === 0) return [];

  await database.transaction(async tx => {
    for (const group of prune) {
      await tx.run('DELETE FROM target_groups WHERE group_name = ?', [group]);
      await tx.run('DELETE FROM group_orders WHERE group_name = ?', [group]);
    }
  });
  return [...prune];
}

/**
 * Update sort_order for multiple targets in a batch
 */
export async function updateTargetSortOrders(updates: { id: string; sortOrder: number; group?: string }[]): Promise<void> {
  const database = await getDatabase();

  for (const update of updates) {
    if (update.group !== undefined) await keepGroup(database, update.group);
  }

  for (const update of updates) {
    const fields = ['sort_order = ?'];
    const values: (string | number)[] = [update.sortOrder];
    if (update.group !== undefined) {
      fields.push('group_name = ?');
      values.push(normalizeGroupPath(update.group));
    }
    await database.run(`UPDATE targets SET ${fields.join(', ')} WHERE id = ?`, [...values, update.id]);
  }
}

/** The width to draw a period in: the one wanted, or an hour where part of it is only kept by the hour. */
export async function finestBucket(targetIds: readonly string[], startTime: Date, endTime: Date, wantedMs: number): Promise<number> {
  if (wantedMs >= SUMMARY_MS) return wantedMs;
  return (await reachesSummaries(await getDatabase(), targetIds, startTime.getTime(), endTime.getTime())) ? SUMMARY_MS : wantedMs;
}

/**
 * Aggregate measurements into fixed time buckets in SQL.
 *
 * The alternative — shipping every raw row and folding them in the browser —
 * makes the response grow without bound: a 30-day window at a 30-second probe
 * interval is roughly 86,000 rows per target. Bucketing here keeps the payload
 * proportional to the number of points the chart can actually draw.
 *
 * Empty buckets are simply absent from the result. Callers distinguish "no
 * probe ran" from "probe ran and lost everything" by the presence of the row,
 * not by a zero.
 *
 * Pass a `family` to read one side of a target probed over both, and a
 * `probe` to read one of the probes that measure it.
 *
 * Where the period reaches back to what is only kept by the hour, that is part
 * of it. Take `bucketMs` from `finestBucket`, or those hours are drawn as
 * points with gaps between them.
 */
export async function getBucketedMeasurements(
  targetId: string,
  startTime: Date,
  endTime: Date,
  bucketMs: number,
  scope: ReadingScope = {}
): Promise<BucketedMeasurement[]> {
  const database = await getDatabase();
  const width = Math.max(1000, Math.floor(bucketMs));
  const only = readingFilter(scope);

  const start = startTime.getTime();
  const end = endTime.getTime();
  const ofReadings = database.all<BucketRow>(
    `SELECT
       (timestamp / ?) * ? AS bucket_start,
       COUNT(*)            AS samples,
       COUNT(latency)      AS answered,
       AVG(latency)        AS avg_latency,
       MIN(COALESCE(latency_min, latency)) AS min_latency,
       MAX(COALESCE(latency_max, latency)) AS max_latency,
       -- Averaging each percentile across the probes in a bucket is an
       -- approximation, but a faithful one for drawing: the alternative is
       -- shipping every raw sample to recompute quantiles in the browser.
       AVG(latency_p10) AS p10_latency,
       AVG(latency_p25) AS p25_latency,
       AVG(latency_p50) AS p50_latency,
       AVG(latency_p75) AS p75_latency,
       AVG(latency_p90) AS p90_latency,
       AVG(COALESCE(packet_loss, 0)) AS avg_loss,
       MAX(COALESCE(packet_loss, 0)) AS max_loss,
       AVG(jitter)         AS avg_jitter,
       SUM(success)        AS successes
     FROM measurements
     WHERE target_id = ? AND timestamp >= ? AND timestamp <= ? ${only.clause}
     GROUP BY bucket_start
     ORDER BY bucket_start ASC`,
    [width, width, targetId, start, end, ...only.params]
  );
  const [found, further] = await Promise.all([ofReadings, reachesSummaries(database, [targetId], start, end)]);
  const rows = further ? joinBuckets(found, await summaryBuckets(database, targetId, start, end, width, scope)) : found;

  return rows.map(r => ({
    // Centre of the bucket: a point drawn at the left edge implies the
    // reading happened at a moment no measurement was taken.
    timestamp: new Date(r.bucket_start + width / 2),
    sampleCount: r.samples,
    latency: r.avg_latency,
    minLatency: r.min_latency,
    maxLatency: r.max_latency,
    p10Latency: r.p10_latency,
    p25Latency: r.p25_latency,
    p50Latency: r.p50_latency,
    p75Latency: r.p75_latency,
    p90Latency: r.p90_latency,
    packetLoss: r.avg_loss ?? 0,
    maxPacketLoss: r.max_loss ?? 0,
    jitter: r.avg_jitter,
    isOnline: r.successes > 0,
  }));
}

/**
 * How each resolver of a DNS target did in every probe of a period, oldest
 * first. Probes taken before the target had resolvers of its own, and so with
 * nothing to say about them, are left out.
 */
export async function getResolverRounds(
  targetId: string,
  startTime: Date,
  endTime: Date,
  scope: ReadingScope = {}
): Promise<Array<{ timestamp: number; readings: DnsResolverReading[] }>> {
  const database = await getDatabase();
  // A target on both families asks for a different record over each, and the
  // two are not one resolver's line. Nor are two probes': each asks its own.
  const only = readingFilter(scope);

  const rows = await database.all<{ timestamp: number; details: string }>(// The text is looked for before any of it is parsed: on a target that has
    // only lately been given resolvers most rows have none to read.
    `SELECT timestamp, details FROM measurements
     WHERE target_id = ? AND timestamp >= ? AND timestamp <= ? ${only.clause} AND details LIKE '%"resolvers"%'
     ORDER BY timestamp ASC`,
    [targetId, startTime.getTime(), endTime.getTime(), ...only.params]
  );

  return rows.flatMap(row => {
    const readings = parseJson<ProbeDetails>(row.details)?.resolvers;
    return Array.isArray(readings) && readings.length > 0 ? [{ timestamp: row.timestamp, readings }] : [];
  });
}

/**
 * The blacklist readings of a check since a time, oldest first: what each said
 * of every list, for the week of listings on the check's page. Only checks that
 * kept their results are read.
 */
export async function getBlacklistReadings(targetId: string, since: number): Promise<Array<{ timestamp: number; details: ProbeDetails }>> {
  const database = await getDatabase();
  const rows = await database.all<{ timestamp: number; details: string }>(`SELECT timestamp, details FROM measurements
     WHERE target_id = ? AND timestamp >= ? ${readingFilter().clause} AND details LIKE '%"results"%'
     ORDER BY timestamp ASC`,
    [targetId, since]
  );
  return rows.flatMap(row => {
    const details = parseJson<ProbeDetails>(row.details);
    return details ? [{ timestamp: row.timestamp, details }] : [];
  });
}

/**
 * Delete measurements older than the retention window, keeping a summary of
 * each hour of them for as long as `summaryDays` says: null for good, or
 * undefined for no summaries. Ones made before that was turned off are left.
 *
 * Returns the number of rows removed so the caller can log it; a retention job
 * that silently does nothing is indistinguishable from one that is not running.
 */
export async function cleanOldMeasurements(daysToKeep: number = 90, summaryDays: number | null | undefined = retention().summaries): Promise<number> {
  const database = await getDatabase();
  const daysAgo = (days: number) => Math.floor(Date.now() - days * 24 * 60 * 60 * 1000);
  const cutoffTime = daysAgo(daysToKeep);

  let removed = 0;
  if (summaryDays === undefined) {
    removed = await database.run('DELETE FROM measurements WHERE timestamp < ?', [cutoffTime]);
  } else {
    if (summaryDays !== null) {
      removed = await database.run('DELETE FROM measurements WHERE timestamp < ?', [Math.min(cutoffTime, daysAgo(summaryDays))]);
      await database.run('DELETE FROM hourly_readings WHERE hour < ?', [daysAgo(summaryDays)]);
    }
    removed += await summariseBefore(database, cutoffTime);
  }

  // A probe taken off a monitor is listed only while readings of it remain.
  await database.run(`DELETE FROM target_probes WHERE removed_at IS NOT NULL
       AND NOT EXISTS (SELECT 1 FROM measurements m WHERE m.target_id = target_probes.target_id AND m.probe = target_probes.probe)
       AND NOT EXISTS (SELECT 1 FROM hourly_readings h WHERE h.target_id = target_probes.target_id AND h.probe = target_probes.probe)`
  );
  return removed;
}

/**
 * Recent measurements for every target, newest last, capped per target.
 *
 * Feeds the sparkline traces in the sidebar. One query rather
 * than one query per target, so adding targets does not multiply round trips.
 *
 * Rows sharing a target and a timestamp are one round of a target probed over
 * both families, and are drawn as one point carrying the worse loss. Left as
 * two, the trace would zigzag between the IPv4 and IPv6 latencies.
 *
 * Of one probe when `probe` is given, otherwise of each target's primary
 * probe: a monitor measured from several would otherwise zigzag between them.
 */
export async function getRecentSeriesForAllTargets(
  pointsPerTarget = 24,
  probe?: ProbeId
): Promise<Record<string, SparklinePoint[]>> {
  const database = await getDatabase();
  const limit = Math.min(120, Math.max(2, Math.floor(pointsPerTarget)));
  const from = probe ? '?' : "COALESCE(tp.probe, 'local')";

  const rows = await database.all<{
    target_id: string;
    timestamp: number;
    latency: number | null;
    packet_loss: number;
  }>(
    `SELECT t.id AS target_id, r.*
     FROM targets t
     LEFT JOIN target_probes tp ON tp.target_id = t.id AND tp.position = 0 AND tp.removed_at IS NULL
     -- Only the newest rows of each target are looked at. A target probed over
     -- both families has two rows per reading, so twice the limit is read, and
     -- the newest readings among them kept.
     CROSS JOIN LATERAL (
       SELECT timestamp, AVG(latency) AS latency,
              -- A failed probe with no recorded loss lost everything.
              MAX(COALESCE(packet_loss, CASE WHEN success = 1 THEN 0 ELSE 100 END)) AS packet_loss
       FROM (
         SELECT timestamp, latency, packet_loss, success FROM measurements
         WHERE target_id = t.id AND probe = ${from}
         ORDER BY timestamp DESC LIMIT ?
       ) newest
       GROUP BY timestamp
       ORDER BY timestamp DESC LIMIT ?
     ) r
     ORDER BY t.id ASC, r.timestamp ASC`,
    [...(probe ? [probe] : []), limit * 2, limit]
  );

  const series: Record<string, SparklinePoint[]> = {};
  for (const r of rows) (series[r.target_id] ??= []).push({ timestamp: r.timestamp, latency: r.latency, packetLoss: r.packet_loss });
  return series;
}
