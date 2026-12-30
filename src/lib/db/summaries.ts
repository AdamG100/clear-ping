import { PACKET_LOSS_BANDS } from '../charts/packet-loss-colors';
import type { Database } from './connection';

/**
 * Summaries: an hour, and a day, of readings from one probe as one row each.
 *
 * Ninety days of a monitor measured every minute is 130,000 readings, and a
 * chart of them has 400 points. So every day that is over is summarised once,
 * in `hourly_readings` and `daily_readings`, and a long period is read from
 * those (history.ts). The day that is still going is always read as it is, so
 * nothing shown is ever behind. They are also what is left of readings too old
 * to be kept in full, where CLEARPING_SUMMARY_DAYS asks for that (retention.ts).
 *
 * All of a day is written at once, a probe's hours beside each other: a few
 * pages once a day, for a disk that wears, and few of them to read back.
 * `summary_state` says how far it has got. There can be more than one row for
 * an hour or a day (two monitors merged into one), so what reads them adds up
 * and weighs by how many readings each one stands for.
 *
 * `resolver` is empty for a monitor's own readings. A DNS monitor's resolvers
 * have rows of their own, under what says which resolver it was (as JSON).
 */

export const HOUR_MS = 60 * 60 * 1000;
export const DAY_MS = 24 * HOUR_MS;

/**
 * How long after a day is over it is summarised. A reading is stamped when it
 * starts and stored when it ends, a couple of minutes later through a probe agent.
 */
const SETTLE_MS = 10 * 60 * 1000;

/** What a reading lost: one that got nothing back lost everything it sent. */
const LOST = 'CASE WHEN success = 1 THEN COALESCE(packet_loss, 0) ELSE 100 END';
/** How many readings had at most as much loss as each of PACKET_LOSS_BANDS but the last. */
export const WITHIN_BANDS = PACKET_LOSS_BANDS.slice(0, -1).map(band => `COUNT(*) FILTER (WHERE ${LOST} <= ${band.maxLoss})::int`).join(', ');

export const PERCENTILES = ['p10', 'p25', 'p50', 'p75', 'p90'] as const;
const MIDDLES = PERCENTILES.map(p => `latency_${p}`);

// ─── How often each value came up ───────────────────────────────────────────

/**
 * A median cannot be had from other medians, so a day also keeps how many of
 * its readings fell in each step of a scale, where every step is a little
 * wider than the one before. Those add up over any number of days, and give
 * the median of them to within half a step: half a percent of a latency.
 * Jitter is spread much wider, and its steps are too, or it would be most of
 * what there is to read.
 */
const LOWEST = 0.01;
const WIDER = { latency: Math.log(1.01), jitter: Math.log(1.03) };
export type Stepped = keyof typeof WIDER;

/** The step a time in milliseconds is in. */
export const stepOf = (of: Stepped, value: string = of) => `(CASE WHEN ${value} > ${LOWEST} THEN ceil(ln(${value} / ${LOWEST}) / ${WIDER[of]}) ELSE 0 END)::int`;

/** The same, for one that is not in the database. */
export const stepFor = (of: Stepped, value: number) => (value > LOWEST ? Math.ceil(Math.log(value / LOWEST) / WIDER[of]) : 0);

/** Where a step ends, in milliseconds. It begins where the one before it does. */
const endOf = (of: Stepped, step: number) => (step < 0 ? 0 : LOWEST * Math.exp(step * WIDER[of]));

/** How many values there were in each step. */
export type Steps = Map<number, number>;

/** The values that so many of a hundred are at or below, as percentile_cont gives them; null with nothing to take them from. */
export function percentilesOf(of: Stepped, steps: Steps, wanted: readonly number[]): Array<number | null> {
  const sorted = [...steps].sort((a, b) => a[0] - b[0]);
  const total = sorted.reduce((sum, [, count]) => sum + count, 0);
  if (total === 0) return wanted.map(() => null);
  return wanted.map(share => {
    const place = share * (total - 1);
    let before = 0;
    for (const [step, count] of sorted) {
      // Taken to be spread evenly over the step it is in.
      if (place < before + count) return endOf(of, step - 1) + (endOf(of, step) - endOf(of, step - 1)) * ((place - before + 0.5) / count);
      before += count;
    }
    return endOf(of, sorted[sorted.length - 1][0]);
  });
}

// ─── Making them ────────────────────────────────────────────────────────────

/** What a row of either table says, apart from what it is of. The columns a chart is drawn from come first. */
const FIGURES = [
  'readings', 'answered', 'failures', 'latency', 'latency_min', 'latency_max', ...MIDDLES, 'packet_loss', 'packet_loss_max', 'jitter',
  'lossy', 'within', 'latency_spread', 'packet_loss_min', 'jitter_min', 'jitter_max', 'jitter_spread',
];

const SPREAD = 'percentile_cont(ARRAY[0.1, 0.5, 0.9]) WITHIN GROUP';

/** FIGURES, worked out from readings. `middles` is for readings that have no percentiles of their own. */
const figuresOf = (middles = MIDDLES.map(column => `AVG(${column})`)) => `
  COUNT(*), COUNT(latency), COUNT(*) FILTER (WHERE success = 0),
  AVG(latency), MIN(COALESCE(latency_min, latency)), MAX(COALESCE(latency_max, latency)), ${middles.join(', ')},
  AVG(COALESCE(packet_loss, 0)), MAX(COALESCE(packet_loss, 0)), AVG(jitter),
  COUNT(*) FILTER (WHERE success = 1 AND packet_loss > 0), ARRAY[${WITHIN_BANDS}], ${SPREAD} (ORDER BY latency),
  MIN(COALESCE(packet_loss, 0)), MIN(jitter), MAX(jitter), ${SPREAD} (ORDER BY jitter)`;

/** Each reading of a stretch of time, given as two values. */
const READINGS = `
  SELECT target_id, probe, family, ''::text AS resolver, timestamp, success, packet_loss, latency, latency_min, latency_max, ${MIDDLES.join(', ')}, jitter
  FROM measurements WHERE timestamp >= ? AND timestamp < ?`;

/**
 * What each resolver of a DNS monitor did in each of its readings, in the same
 * shape. `clearping_json` gives nothing for text that is not JSON, so that one
 * damaged reading does not stop a day from being summarised.
 */
const number = (field: string) => `CASE WHEN jsonb_typeof(r -> '${field}') = 'number' THEN (r ->> '${field}')::float8 END`;
const RESOLVERS = `
  SELECT target_id, probe, family, resolver, timestamp, (latency IS NOT NULL)::int AS success, COALESCE(loss, 0) AS packet_loss, latency,
    NULL::float8 AS latency_min, NULL::float8 AS latency_max, NULL::float8 AS jitter
  FROM (
    SELECT target_id, probe, family, timestamp, ${number('latency')} AS latency, ${number('loss')} AS loss,
      jsonb_strip_nulls(jsonb_build_object('label', r -> 'label', 'protocol', r -> 'protocol', 'server', r -> 'server'))::text AS resolver
    FROM (
      SELECT target_id, probe, family, timestamp, clearping_json(details) -> 'resolvers' AS resolvers
      FROM measurements WHERE timestamp >= ? AND timestamp < ? AND details LIKE '%"resolvers"%'
      OFFSET 0 -- So that the text is read once, and not each time it is named above.
    ) told CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(resolvers) = 'array' THEN resolvers END) r
  ) each`;
/** A resolver keeps one time a reading, so the middle of them is all there is to draw. */
const ONLY_THE_MIDDLE = PERCENTILES.map(p => (p === 'p50' ? 'percentile_cont(0.5) WITHIN GROUP (ORDER BY latency)' : 'NULL::float8'));

const OF = ['target_id', 'probe', 'resolver', 'family'];
const same = (a: string, b: string) => OF.map(column => (column === 'family' ? `COALESCE(${a}.family, 0) = COALESCE(${b}.family, 0)` : `${a}.${column} = ${b}.${column}`)).join(' AND ');

/** How many of `source` fell in each step, as two arrays for each thing they are of. */
const stepsOf = (column: Stepped) => `
  SELECT ${OF.join(', ')}, array_agg(step ORDER BY step)::smallint[] AS steps, array_agg(count ORDER BY step)::int[] AS counts
  FROM (SELECT ${OF.join(', ')}, ${stepOf(column)} AS step, COUNT(*) AS count FROM source WHERE ${column} IS NOT NULL GROUP BY ${OF.join(', ')}, step) counted
  GROUP BY ${OF.join(', ')}`;

const STEPS = 'latency_steps, latency_counts, jitter_steps, jitter_counts';

/**
 * The day of the hours whose readings are gone, which there are from before
 * days were kept: made from the hours, so its median is close and no more.
 */
function summariseHours(tx: Database, day: number): Promise<number> {
  const columns = FIGURES.filter(column => !column.endsWith('_spread'));
  const steps = (column: Stepped) => `
    SELECT ${OF.join(', ')}, array_agg(step ORDER BY step)::smallint[] AS steps, array_agg(count ORDER BY step)::int[] AS counts
    FROM (
      SELECT ${OF.join(', ')}, ${stepOf(column, 'value::float8')} AS step, SUM(${pointWeight})::int AS count
      FROM hours CROSS JOIN LATERAL unnest(${column}_spread) WITH ORDINALITY AS point(value, place)
      WHERE value IS NOT NULL GROUP BY ${OF.join(', ')}, step
    ) counted GROUP BY ${OF.join(', ')}`;
  return tx.run(
    `WITH hours AS MATERIALIZED (SELECT * FROM hourly_readings WHERE hour >= ? AND hour < ?),
       figures AS (SELECT ${OF.join(', ')}, MAX(hour), ${columns.map(summed).join(', ')} FROM hours GROUP BY ${OF.join(', ')}),
       latencies AS (${steps('latency')}), jitters AS (${steps('jitter')})
     INSERT INTO daily_readings (${OF.join(', ')}, last_at, ${columns.join(', ')}, day, ${STEPS})
     SELECT f.*, ?::bigint, l.steps, l.counts, j.steps, j.counts
     FROM figures f LEFT JOIN latencies l ON ${same('l', 'f')} LEFT JOIN jitters j ON ${same('j', 'f')}`,
    [day, day + DAY_MS, day]
  );
}

/** Returns whether there was anything in it. */
async function summariseDay(tx: Database, day: number): Promise<boolean> {
  let made = await summariseHours(tx, day);
  for (const [source, figures] of [[READINGS, figuresOf()], [RESOLVERS, figuresOf(ONLY_THE_MIDDLE)]]) {
    // The readings are gone through once, for the hours and the day both.
    made += await tx.run(
      `WITH source AS MATERIALIZED (${source}),
         hours AS (
           INSERT INTO hourly_readings (${OF.join(', ')}, hour, ${FIGURES.join(', ')})
           SELECT ${OF.join(', ')}, timestamp / ${HOUR_MS} * ${HOUR_MS} AS hour, ${figures} FROM source
           GROUP BY ${OF.join(', ')}, hour ORDER BY ${OF.join(', ')}, hour
         ),
         figures AS (SELECT ${OF.join(', ')}, MAX(timestamp), ${figures} FROM source GROUP BY ${OF.join(', ')}),
         latencies AS (${stepsOf('latency')}), jitters AS (${stepsOf('jitter')})
       INSERT INTO daily_readings (${OF.join(', ')}, last_at, ${FIGURES.join(', ')}, day, ${STEPS})
       SELECT f.*, ?::bigint, l.steps, l.counts, j.steps, j.counts
       FROM figures f LEFT JOIN latencies l ON ${same('l', 'f')} LEFT JOIN jitters j ON ${same('j', 'f')}`,
      [day, day + DAY_MS, day]
    );
    // With no reading at all there is none of a resolver either.
    if (made === 0) return false;
  }
  return true;
}

/**
 * How far the summaries have got: every day before `until` has them. Readings
 * from before `readingsFrom` may have been deleted. Both are 0 to begin with.
 */
export interface SummaryState {
  until: number;
  readingsFrom: number;
}

async function savedState(database: Database, lock = false): Promise<SummaryState> {
  const row = await database.get<SummaryState>(`SELECT until, readings_from AS "readingsFrom" FROM summary_state${lock ? ' FOR UPDATE' : ''}`);
  return row ?? { until: 0, readingsFrom: 0 };
}

/** What to read by. Never past today, whatever a clock that was wrong left there: today is read as it is. */
export async function summaryState(database: Database): Promise<SummaryState> {
  const { until, readingsFrom } = await savedState(database);
  return { until: Math.min(until, startOf(Date.now(), DAY_MS)), readingsFrom };
}

const startOf = (at: number, width: number) => Math.floor(at / width) * width;

/**
 * Summarise the next day that is over and has none, if there is one. Returns
 * whether there was. Two processes can ask at once: the second waits for the
 * first, and goes on from where it got to.
 */
export async function summariseNextDay(database: Database, now = Date.now()): Promise<boolean> {
  const today = startOf(now - SETTLE_MS, DAY_MS);
  const isUpToDate = (until: number) => until === today || until === today + DAY_MS;
  if (isUpToDate((await savedState(database)).until)) return false;
  return database.transaction(async tx => {
    await tx.run('INSERT INTO summary_state (only_row) VALUES (1) ON CONFLICT DO NOTHING');
    let { until } = await savedState(tx, true);
    if (isUpToDate(until)) return false;
    if (until > today) until = await backTo(tx, today);
    if (until > 0 && (await summariseDay(tx, until))) {
      await tx.run('UPDATE summary_state SET until = ?', [until + DAY_MS]);
      return true;
    }
    // Over any stretch there is nothing from, such as all the time before the first reading.
    const next = await tx.get<{ at: number | null }>(
      `SELECT LEAST((SELECT MIN(timestamp) FROM measurements WHERE timestamp >= ? AND timestamp < ?),
                    (SELECT MIN(hour) FROM hourly_readings WHERE hour >= ? AND hour < ?)) AS at`,
      [until, today, until, today]
    );
    const day = next?.at === null || next?.at === undefined ? null : startOf(next.at, DAY_MS);
    if (day !== null) await summariseDay(tx, day);
    await tx.run('UPDATE summary_state SET until = ?', [day === null ? today : day + DAY_MS]);
    return day !== null;
  });
}

/**
 * The clock was ahead when days were last summarised, as a machine that keeps
 * no time while it is off can start: days still to come were taken to be over.
 * Goes back to the last one that was, and forgets what was made after it.
 */
async function backTo(tx: Database, today: number): Promise<number> {
  const last = await tx.get<{ day: number | null }>('SELECT MAX(day) AS day FROM daily_readings WHERE day <= ?', [today]);
  const until = last?.day === null || last?.day === undefined ? 0 : last.day + DAY_MS;
  await tx.run('DELETE FROM hourly_readings WHERE hour >= ?', [until]);
  await tx.run('DELETE FROM daily_readings WHERE day >= ?', [until]);
  await tx.run('UPDATE summary_state SET readings_from = LEAST(readings_from, COALESCE((SELECT MIN(timestamp) FROM measurements), 0))');
  return until;
}

/** Summarise every day that is over. `pause` is between one and the next, where nobody waits for it and others want the disk. */
export async function summariseDays(database: Database, pause = 0): Promise<number> {
  let days = 0;
  while (await summariseNextDay(database)) {
    days++;
    if (pause > 0) await new Promise(resolve => setTimeout(resolve, pause));
  }
  return days;
}

/** Make a note that readings from before a time are gone. */
export async function readingsGoneBefore(database: Database, at: number): Promise<void> {
  await database.run(
    `INSERT INTO summary_state (readings_from) VALUES (?)
     ON CONFLICT (only_row) DO UPDATE SET readings_from = GREATEST(summary_state.readings_from, excluded.readings_from)`,
    [at]
  );
}

// ─── The tables ─────────────────────────────────────────────────────────────

/** The change that brought the days, to a database that had hours only of what was too old to keep (schema.ts). */
export async function addDailySummaries(tx: Database): Promise<void> {
  await tx.run(`
    CREATE FUNCTION clearping_json(given TEXT) RETURNS jsonb LANGUAGE plpgsql IMMUTABLE AS $$
    BEGIN
      RETURN given::jsonb;
    EXCEPTION WHEN others THEN
      RETURN NULL;
    END $$;

    ALTER TABLE hourly_readings ADD COLUMN resolver TEXT NOT NULL DEFAULT '';
    ALTER TABLE hourly_readings SET (autovacuum_vacuum_insert_scale_factor = 0, autovacuum_vacuum_insert_threshold = 10000);
    DROP INDEX idx_hourly_readings;
    CREATE INDEX idx_hourly_readings ON hourly_readings(target_id, probe, resolver, hour);
    -- For a day of every monitor, and what is past its time: a few kilobytes, as they are stored in the order of the days.
    CREATE INDEX idx_hourly_readings_hour ON hourly_readings USING brin (hour) WITH (pages_per_range = 16, autosummarize = on);

    CREATE TABLE daily_readings (LIKE hourly_readings INCLUDING DEFAULTS INCLUDING CONSTRAINTS,
      last_at BIGINT NOT NULL,
      latency_steps SMALLINT[],
      latency_counts INTEGER[],
      jitter_steps SMALLINT[],
      jitter_counts INTEGER[]
    ) WITH (autovacuum_vacuum_insert_scale_factor = 0, autovacuum_vacuum_insert_threshold = 1000);
    ALTER TABLE daily_readings RENAME COLUMN hour TO day;
    ALTER TABLE daily_readings ADD FOREIGN KEY (target_id) REFERENCES targets(id) ON DELETE CASCADE;
    CREATE INDEX idx_daily_readings ON daily_readings(target_id, probe, resolver, day);
    CREATE INDEX idx_daily_readings_day ON daily_readings USING brin (day) WITH (pages_per_range = 16, autosummarize = on);

    CREATE TABLE summary_state (
      only_row SMALLINT PRIMARY KEY DEFAULT 1 CHECK (only_row = 1),
      until BIGINT NOT NULL DEFAULT 0,
      readings_from BIGINT NOT NULL DEFAULT 0
    );
  `);

  // The hours there are already are of readings that have gone. Their days are made with the rest.
  const kept = await tx.get<{ newest: number | null }>('SELECT MAX(hour) AS newest FROM hourly_readings');
  if (kept?.newest === null || kept?.newest === undefined) return;
  await tx.run('INSERT INTO summary_state (readings_from) SELECT COALESCE(MIN(timestamp), ?) FROM measurements', [kept.newest + HOUR_MS]);
}

// ─── Adding rows up ─────────────────────────────────────────────────────────

/** An hour's 10th, 50th and 90th of a hundred stand for its readings: this many each. */
const pointWeight = 'GREATEST(1, round(answered * (ARRAY[0.3, 0.4, 0.3])[place]))';

/** A mean over rows, each counting for as many readings as it stands for. */
const mean = (column: string, weight: string) =>
  `SUM(${column}::float8 * ${weight}) / NULLIF(SUM(${weight}) FILTER (WHERE ${column} IS NOT NULL), 0)`;

/** One column of FIGURES over several rows. */
export function summed(column: string): string {
  if (['readings', 'answered', 'failures', 'lossy'].includes(column)) return `COALESCE(SUM(${column}), 0)`;
  if (column === 'within') return `ARRAY[${PACKET_LOSS_BANDS.slice(0, -1).map((_, at) => `COALESCE(SUM(within[${at + 1}]), 0)::int`).join(', ')}]`;
  if (column.endsWith('_min')) return `MIN(${column})::float8`;
  if (column.endsWith('_max')) return `MAX(${column})::float8`;
  return mean(column, column === 'packet_loss' ? 'readings' : 'answered');
}

/** How many readings there were in each step, from rows of either table: `step` and `count`. */
export const stepsFrom = (table: 'hourly_readings' | 'daily_readings', column: Stepped, where: string) =>
  table === 'daily_readings'
    ? `SELECT step, SUM(count) AS count FROM daily_readings CROSS JOIN LATERAL unnest(${column}_steps, ${column}_counts) AS kept(step, count) WHERE ${where} GROUP BY step`
    : `SELECT ${stepOf(column, 'value::float8')} AS step, SUM(${pointWeight}) AS count FROM hourly_readings
       CROSS JOIN LATERAL unnest(${column}_spread) WITH ORDINALITY AS point(value, place) WHERE value IS NOT NULL AND ${where} GROUP BY step`;
