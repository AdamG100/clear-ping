import type { LossReadings } from '../reports/loss';
import { getProbeReadings, type ReadingScope } from './database';
import { bucketsOver, partsOf } from './history';
import { getDatabase } from './open';
import { HOUR_MS, summaryState } from './summaries';

/** With more of its readings than this losing something, a period is read in full: picking them out would take longer. */
const FEW = 0.1;

/**
 * What the loss of a period is worked out from: the readings that lost
 * something, and the few after each that say whether it was over. The rest are
 * only counted, by the hour, and in a good month they are nearly all of them.
 */
export async function getLossReadings(targetId: string, startTime: Date, endTime: Date, scope: Required<Pick<ReadingScope, 'probe'>> & ReadingScope): Promise<LossReadings> {
  const database = await getDatabase();
  const state = await summaryState(database);
  // What is only kept by the hour says nothing of one reading after another.
  const from = Math.max(startTime.getTime(), state.readingsFrom);
  const to = endTime.getTime() + 1;
  const family = scope.family ? `AND family = ${scope.family === 4 ? 4 : 6}` : '';
  const where = `target_id = ? AND probe = ? AND timestamp >= ? AND timestamp < ? ${family}`;
  const params = [targetId, scope.probe, from, to];

  const [[hours], ends, lost] = await Promise.all([
    bucketsOver(database, [{ targetId, ...scope }], partsOf(state, from, to, HOUR_MS), HOUR_MS),
    database.get<{ first: number | null; last: number | null }>(
      `SELECT (SELECT timestamp FROM measurements WHERE ${where} ORDER BY timestamp LIMIT 1) AS first,
              (SELECT timestamp FROM measurements WHERE ${where} ORDER BY timestamp DESC LIMIT 1) AS last`,
      [...params, ...params]
    ),
    database.get<{ count: number }>(`SELECT COUNT(*) AS count FROM measurements WHERE ${where} AND (success = 0 OR packet_loss > 0)`, params),
  ]);
  const period = {
    readings: hours.reduce((sum, hour) => sum + hour.samples, 0),
    first: ends?.first ?? null,
    last: ends?.last ?? null,
    hours: hours.map(hour => ({ at: hour.bucket_start, readings: hour.samples })),
  };
  if ((lost?.count ?? 0) > period.readings * FEW) {
    return { period, told: await getProbeReadings(targetId, new Date(from), endTime, scope) };
  }

  const rows = await database.all<{ timestamp: number; latency: number | null; packet_loss: number | null; success: number; error_message: string | null }>(
    `WITH lost AS MATERIALIZED (
       SELECT timestamp, latency, packet_loss, success, family, error_message FROM measurements WHERE ${where} AND (success = 0 OR packet_loss > 0)
     )
     SELECT * FROM lost
     UNION ALL
     SELECT DISTINCT after.* FROM (SELECT DISTINCT timestamp FROM lost) at CROSS JOIN LATERAL (
       SELECT timestamp, latency, packet_loss, success, family, NULL::text AS error_message FROM measurements
       -- Enough for two after it, with those of the same moment over the other address family.
       WHERE target_id = ? AND probe = ? AND timestamp >= at.timestamp AND timestamp < ? ${family} ORDER BY timestamp LIMIT 6
     ) after WHERE NOT (after.success = 0 OR COALESCE(after.packet_loss, 0) > 0)
     ORDER BY timestamp`,
    [...params, targetId, scope.probe, to]
  );
  return {
    period,
    told: rows.map(row => ({
      timestamp: row.timestamp,
      latency: row.latency,
      packetLoss: row.packet_loss ?? 0,
      success: row.success === 1,
      errorMessage: row.error_message ?? undefined,
    })),
  };
}
