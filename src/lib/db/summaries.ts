import { PACKET_LOSS_BANDS } from '../charts/packet-loss-colors';
import type { Database } from './connection';
import type { ReadingScope } from './database';

/**
 * Hourly summaries: what is kept of readings too old to be kept in full, when
 * CLEARPING_SUMMARY_DAYS asks for it (retention.ts).
 *
 * An hour of readings from one probe becomes one row of `hourly_readings` in
 * the same step that deletes them, so it is written once, when it is needed,
 * and an hour is always in one table or the other. There can be more than one
 * row for an hour (two monitors merged into one), so what reads them adds up
 * and weighs by how many readings each one stands for.
 */

export const SUMMARY_MS = 60 * 60 * 1000;
const DAY_MS = 24 * SUMMARY_MS;

/** How much is summarised at a time: little enough to be worked out in memory. */
const STRETCH_MS = 6 * SUMMARY_MS;

/** What a reading lost: one that got nothing back lost everything it sent. */
const LOST = 'CASE WHEN success = 1 THEN COALESCE(packet_loss, 0) ELSE 100 END';
/** How many readings had at most as much loss as each of PACKET_LOSS_BANDS but the last. */
export const WITHIN_BANDS = PACKET_LOSS_BANDS.slice(0, -1).map(band => `COUNT(*) FILTER (WHERE ${LOST} <= ${band.maxLoss})::int`).join(', ');

const PERCENTILES = ['p10', 'p25', 'p50', 'p75', 'p90'] as const;

/** Turn every reading from before `cutoff` into hourly summaries. Returns how many readings that was. */
export async function summariseBefore(database: Database, cutoff: number): Promise<number> {
  const end = Math.floor(cutoff / SUMMARY_MS) * SUMMARY_MS;
  let summarised = 0;
  for (;;) {
    const oldest = await database.get<{ at: number | null }>('SELECT MIN(timestamp) AS at FROM measurements WHERE timestamp < ?', [end]);
    if (oldest?.at === null || oldest?.at === undefined) return summarised;

    const until = Math.min(end, Math.floor(oldest.at / SUMMARY_MS) * SUMMARY_MS + STRETCH_MS);
    // One statement, so it all happens or none does, and a reading deleted by
    // two of these at once is only summarised by the one that deleted it.
    const done = await database.get<{ readings: number }>(
      `WITH gone AS (
         DELETE FROM measurements WHERE timestamp < ?
         RETURNING target_id, timestamp, probe, family, success, packet_loss, latency, latency_min, latency_max,
           ${PERCENTILES.map(p => `latency_${p}`).join(', ')}, jitter
       ), kept AS (
         INSERT INTO hourly_readings (target_id, hour, probe, family, readings, answered, failures, lossy, within,
           latency, latency_min, latency_max, ${PERCENTILES.map(p => `latency_${p}`).join(', ')}, latency_spread,
           packet_loss, packet_loss_min, packet_loss_max, jitter, jitter_min, jitter_max, jitter_spread)
         SELECT target_id, timestamp / ${SUMMARY_MS} * ${SUMMARY_MS}, probe, family, COUNT(*), COUNT(latency),
           COUNT(*) FILTER (WHERE success = 0), COUNT(*) FILTER (WHERE success = 1 AND packet_loss > 0), ARRAY[${WITHIN_BANDS}],
           AVG(latency), MIN(COALESCE(latency_min, latency)), MAX(COALESCE(latency_max, latency)),
           ${PERCENTILES.map(p => `AVG(latency_${p})`).join(', ')},
           percentile_cont(ARRAY[0.1, 0.5, 0.9]) WITHIN GROUP (ORDER BY latency),
           AVG(COALESCE(packet_loss, 0)), MIN(COALESCE(packet_loss, 0)), MAX(COALESCE(packet_loss, 0)),
           AVG(jitter), MIN(jitter), MAX(jitter),
           percentile_cont(ARRAY[0.1, 0.5, 0.9]) WITHIN GROUP (ORDER BY jitter)
         FROM gone GROUP BY 1, 2, 3, 4
       )
       SELECT COUNT(*) AS readings FROM gone`,
      [until]
    );
    summarised += done?.readings ?? 0;
  }
}

/**
 * Whether a period reaches into what is only kept by the hour, for any of
 * these monitors. Then a chart of it is drawn no finer than that.
 */
export async function reachesSummaries(database: Database, targetIds: readonly string[], start: number, end: number): Promise<boolean> {
  // Nothing from the last day has been summarised, and that is what is asked for most.
  if (targetIds.length === 0 || start > Date.now() - DAY_MS) return false;
  const found = await database.get(
    'SELECT 1 FROM hourly_readings WHERE target_id = ANY(?::text[]) AND hour >= ? AND hour <= ? LIMIT 1',
    [targetIds, start, end]
  );
  return found !== undefined;
}

function scoped(scope: ReadingScope): { clause: string; params: unknown[] } {
  return {
    clause: `${scope.probe ? 'AND probe = ?' : ''} ${scope.family ? 'AND family = ?' : ''}`,
    params: [...(scope.probe ? [scope.probe] : []), ...(scope.family ? [scope.family] : [])],
  };
}

/** A mean over the summaries, each counting for as many readings as it stands for. */
const mean = (column: string, weight = 'answered') =>
  `SUM(${column}::float8 * ${weight}) / NULLIF(SUM(${weight}) FILTER (WHERE ${column} IS NOT NULL), 0)`;

export interface BucketRow {
  bucket_start: number;
  samples: number;
  answered: number;
  successes: number;
  avg_latency: number | null;
  min_latency: number | null;
  max_latency: number | null;
  p10_latency: number | null;
  p25_latency: number | null;
  p50_latency: number | null;
  p75_latency: number | null;
  p90_latency: number | null;
  avg_loss: number | null;
  max_loss: number | null;
  avg_jitter: number | null;
}

/** The summaries of a period in buckets, as getBucketedMeasurements asks for the readings of one. */
export function summaryBuckets(database: Database, targetId: string, start: number, end: number, width: number, scope: ReadingScope): Promise<BucketRow[]> {
  const only = scoped(scope);
  return database.all<BucketRow>(
    `SELECT hour / ?::bigint * ?::bigint AS bucket_start,
       SUM(readings) AS samples, SUM(answered) AS answered, SUM(readings - failures) AS successes,
       ${mean('latency')} AS avg_latency, MIN(latency_min)::float8 AS min_latency, MAX(latency_max)::float8 AS max_latency,
       ${PERCENTILES.map(p => `${mean(`latency_${p}`)} AS ${p}_latency`).join(', ')},
       ${mean('packet_loss', 'readings')} AS avg_loss, MAX(packet_loss_max)::float8 AS max_loss, ${mean('jitter')} AS avg_jitter
     FROM hourly_readings
     WHERE target_id = ? AND hour >= ? AND hour <= ? ${only.clause}
     GROUP BY bucket_start`,
    [width, width, targetId, start, end, ...only.params]
  );
}

export interface StatisticsRow {
  total: number;
  /** How many of them have a latency. */
  answered: number;
  avg_latency: number | null;
  min_latency: number | null;
  max_latency: number | null;
  avg_jitter: number | null;
  min_jitter: number | null;
  max_jitter: number | null;
  avg_loss: number | null;
  min_loss: number | null;
  max_loss: number | null;
  failures: number;
  lossy: number;
  last_probe: number | null;
  /** The 10th, 50th and 90th of a hundred, or null with nothing to take them from. */
  latency_spread: Array<number | null> | null;
  jitter_spread: Array<number | null> | null;
  /** How many readings had at most as much loss as each of PACKET_LOSS_BANDS but the last. */
  within: number[];
}

/** The figures of a period's summaries, but for the median and what is around it: those are not to be had from the summaries alone (`spreads`). */
export type SummedRow = Omit<StatisticsRow, 'latency_spread' | 'jitter_spread'>;

export function summaryStatistics(database: Database, targetId: string, start: number, end: number, scope: ReadingScope): Promise<SummedRow | undefined> {
  const only = scoped(scope);
  return database.get<SummedRow>(
    `SELECT COALESCE(SUM(readings), 0) AS total, COALESCE(SUM(answered), 0) AS answered,
       ${mean('latency')} AS avg_latency, MIN(latency_min)::float8 AS min_latency, MAX(latency_max)::float8 AS max_latency,
       ${mean('jitter')} AS avg_jitter, MIN(jitter_min)::float8 AS min_jitter, MAX(jitter_max)::float8 AS max_jitter,
       ${mean('packet_loss', 'readings')} AS avg_loss, MIN(packet_loss_min)::float8 AS min_loss, MAX(packet_loss_max)::float8 AS max_loss,
       COALESCE(SUM(failures), 0) AS failures, COALESCE(SUM(lossy), 0) AS lossy, MAX(hour) AS last_probe,
       ARRAY[${PACKET_LOSS_BANDS.slice(0, -1).map((_, at) => `COALESCE(SUM(within[${at + 1}]), 0)::int`).join(', ')}] AS within
     FROM hourly_readings
     WHERE target_id = ? AND hour >= ? AND hour <= ? ${only.clause}`,
    [targetId, start, end, ...only.params]
  );
}

type Spreads = Pick<StatisticsRow, 'latency_spread' | 'jitter_spread'>;

/**
 * The median of a period that is partly summaries, and where most of it is.
 *
 * Each hour stands as three readings: its 10th, 50th and 90th of a hundred.
 * Taken over all of those, the spread takes in how the hours differ from each
 * other, as well as what each varied by. The hours that are still readings are
 * brought down to the same three first, or each would count for many times as
 * much as one that is not.
 */
export async function spreads(
  database: Database,
  targetId: string,
  start: number,
  end: number,
  scope: ReadingScope,
  /** What picks out the readings of the scope. */
  readings: { clause: string; params: readonly unknown[] }
): Promise<Spreads> {
  const only = scoped(scope);
  const at = 'percentile_cont(ARRAY[0.1, 0.5, 0.9]) WITHIN GROUP';
  const row = await database.get<Spreads>(
    `SELECT ${at} (ORDER BY latency) AS latency_spread, ${at} (ORDER BY jitter) AS jitter_spread FROM (
       SELECT unnest(latency_spread)::float8 AS latency, unnest(jitter_spread)::float8 AS jitter FROM (
         SELECT latency_spread, jitter_spread FROM hourly_readings
         WHERE target_id = ? AND hour >= ? AND hour <= ? ${only.clause}
         UNION ALL
         SELECT (${at} (ORDER BY latency))::real[], (${at} (ORDER BY jitter))::real[] FROM measurements
         WHERE target_id = ? AND timestamp >= ? AND timestamp <= ? ${readings.clause}
         GROUP BY timestamp / ${SUMMARY_MS}
       ) hours
     ) points`,
    [targetId, start, end, ...only.params, targetId, start, end, ...readings.params]
  );
  return row!;
}

// ─── Putting the two together ───────────────────────────────────────────────

type Maybe = number | null;

const together = (a: Maybe, ofA: number, b: Maybe, ofB: number): Maybe =>
  a === null || ofA === 0 ? b : b === null || ofB === 0 ? a : (a * ofA + b * ofB) / (ofA + ofB);
const least = (a: Maybe, b: Maybe): Maybe => (a === null ? b : b === null ? a : Math.min(a, b));
const most = (a: Maybe, b: Maybe): Maybe => (a === null ? b : b === null ? a : Math.max(a, b));

/** One set of buckets from the readings and the summaries, oldest first. The two share at most the one where they meet. */
export function joinBuckets(readings: BucketRow[], summaries: BucketRow[]): BucketRow[] {
  const joined = new Map(summaries.map(row => [row.bucket_start, row]));
  for (const row of readings) {
    const other = joined.get(row.bucket_start);
    const answered = (of: 'avg_latency' | 'avg_jitter' | `${(typeof PERCENTILES)[number]}_latency`) => together(row[of], row.answered, other![of], other!.answered);
    joined.set(row.bucket_start, !other ? row : {
      bucket_start: row.bucket_start,
      samples: row.samples + other.samples,
      answered: row.answered + other.answered,
      successes: row.successes + other.successes,
      avg_latency: answered('avg_latency'),
      min_latency: least(row.min_latency, other.min_latency),
      max_latency: most(row.max_latency, other.max_latency),
      p10_latency: answered('p10_latency'),
      p25_latency: answered('p25_latency'),
      p50_latency: answered('p50_latency'),
      p75_latency: answered('p75_latency'),
      p90_latency: answered('p90_latency'),
      avg_loss: together(row.avg_loss, row.samples, other.avg_loss, other.samples),
      max_loss: most(row.max_loss, other.max_loss),
      avg_jitter: answered('avg_jitter'),
    });
  }
  return [...joined.values()].sort((a, b) => a.bucket_start - b.bucket_start);
}

/** The figures of the readings and of the summaries as one, with the spread of both. */
export function joinStatistics(a: SummedRow | undefined, b: SummedRow | undefined, spread: Spreads): StatisticsRow | undefined {
  if (!a || a.total === 0) return b && { ...b, ...spread };
  if (!b || b.total === 0) return { ...a, ...spread };
  return {
    ...spread,
    total: a.total + b.total,
    answered: a.answered + b.answered,
    avg_latency: together(a.avg_latency, a.answered, b.avg_latency, b.answered),
    min_latency: least(a.min_latency, b.min_latency),
    max_latency: most(a.max_latency, b.max_latency),
    avg_jitter: together(a.avg_jitter, a.answered, b.avg_jitter, b.answered),
    min_jitter: least(a.min_jitter, b.min_jitter),
    max_jitter: most(a.max_jitter, b.max_jitter),
    avg_loss: together(a.avg_loss, a.total, b.avg_loss, b.total),
    min_loss: least(a.min_loss, b.min_loss),
    max_loss: most(a.max_loss, b.max_loss),
    failures: a.failures + b.failures,
    lossy: a.lossy + b.lossy,
    last_probe: most(a.last_probe, b.last_probe),
    within: a.within.map((within, at) => within + (b.within[at] ?? 0)),
  };
}
