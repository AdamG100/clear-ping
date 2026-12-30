import type { AddressFamily, BucketedMeasurement, TargetStatistics } from '@/types/probe';
import type { ProbeId } from '@/types/probe-agent';
import type { Database } from './connection';
import { DAY_MS, HOUR_MS, percentilesOf, PERCENTILES, stepOf, stepsFrom, summaryState, summed, WITHIN_BANDS, type Stepped, type Steps, type SummaryState } from './summaries';

/**
 * Reading a period of history: what a chart of it draws, and its figures.
 *
 * A short period is read as it is, reading by reading. The days that are over
 * in a long one are read from their summaries (summaries.ts), and only what is
 * left at either end of them from the readings, so five years take no longer
 * to show than a week. Several lines are asked for together, as a comparison
 * of a group does: one trip to the database for a handful of them, not a dozen
 * for each.
 */

/** One line of history. Every probe it has readings from, or every family, when those are left out. */
export interface Line {
  targetId: string;
  probe?: ProbeId;
  family?: AddressFamily;
  /** One resolver of a DNS monitor, as the summaries name it, and not the monitor's own. Only what is summarised of it is read. */
  resolver?: string;
}

/** A period longer than this has its figures from the summaries. A shorter one is quick to read in full, and its median exact. */
const LONG_MS = 14 * DAY_MS;
export const isLong = (from: number, to: number) => to - from > LONG_MS;

type Source = 'measurements' | 'hourly_readings' | 'daily_readings';
/** A stretch of time and where it is read from. Up to `to`, and not that itself. */
export interface Part {
  source: Source;
  from: number;
  to: number;
}

const up = (at: number, width: number) => Math.ceil(at / width) * width;
const down = (at: number, width: number) => Math.floor(at / width) * width;

/**
 * Where each part of a period is read from. `grain` is the longest a summary
 * may stand for: a day, an hour, or nothing (0), where every reading is wanted.
 * Readings that are gone are read by the hour whatever is asked for.
 */
export function partsOf(state: SummaryState, from: number, to: number, grain: number): Part[] {
  /** From here on every reading is there. */
  const full = up(state.readingsFrom, HOUR_MS);
  const parts: Part[] = [];
  const edge = (from: number, to: number) => {
    const hours = { from: up(from, HOUR_MS), to: Math.min(to, full) };
    if (hours.from < hours.to) parts.push({ source: 'hourly_readings', ...hours });
    if (Math.max(from, full) < to) parts.push({ source: 'measurements', from: Math.max(from, full), to });
  };

  const first = grain ? up(from, grain) : to;
  const last = grain ? Math.min(down(to, grain), state.until) : to;
  if (first >= last) {
    edge(from, to);
    return parts;
  }
  edge(from, first);
  parts.push({ source: grain === DAY_MS ? 'daily_readings' : 'hourly_readings', from: first, to: last });
  edge(last, to);
  return parts;
}

// ─── Asking for several lines at once ───────────────────────────────────────

/** How many lines one query reads: enough to save trips, few enough that a big group is read by several connections. */
const LINES_TOGETHER = 6;

/**
 * What `select` gives for each line over one part. In it, `line` is the line
 * and `WHERE` what picks out its rows, each line's found through the index.
 */
async function perLine<T>(database: Database, lines: readonly Line[], part: Part, select: (where: string) => string): Promise<Array<T & { line: number }>> {
  const readings = part.source === 'measurements';
  const at = { measurements: 'timestamp', hourly_readings: 'hour', daily_readings: 'day' }[part.source];
  const where = `target_id = line.target_id AND probe = ANY(line.probes) AND ${at} >= ? AND ${at} < ?
    AND (line.family IS NULL OR family = line.family)${readings ? '' : ' AND resolver = line.resolver'}`;
  const sql = select(where);
  const window = Array.from({ length: sql.split(where).length - 1 }, () => [part.from, part.to]).flat();

  const batches: Array<Promise<Array<T & { line: number }>>> = [];
  for (let first = 0; first < lines.length; first += LINES_TOGETHER) {
    const batch = lines.slice(first, first + LINES_TOGETHER);
    batches.push(
      database.all<T & { line: number }>(
        `SELECT line.place + ${first}::int AS line, found.*
         FROM (
           SELECT place::int - 1 AS place, target_id, family, resolver,
             CASE WHEN given IS NULL THEN ARRAY(SELECT probe FROM target_probes tp WHERE tp.target_id = asked.target_id) ELSE ARRAY[given] END AS probes
           FROM unnest(?::text[], ?::text[], ?::smallint[], ?::text[]) WITH ORDINALITY AS asked(target_id, given, family, resolver, place)
         ) line CROSS JOIN LATERAL (${sql}) found`,
        [
          batch.map(line => line.targetId),
          batch.map(line => line.probe ?? null),
          batch.map(line => line.family ?? null),
          batch.map(line => line.resolver ?? ''),
          ...window,
        ]
      )
    );
  }
  return (await Promise.all(batches)).flat();
}

// ─── In buckets ─────────────────────────────────────────────────────────────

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

/** What a bucket says, from the readings in it. */
const BUCKET_OF_READINGS = `
  COUNT(*) AS samples, COUNT(latency) AS answered, SUM(success) AS successes,
  AVG(latency) AS avg_latency, MIN(COALESCE(latency_min, latency)) AS min_latency, MAX(COALESCE(latency_max, latency)) AS max_latency,
  -- The mean of each percentile over the readings in a bucket is an
  -- approximation, but a faithful one for drawing: the alternative is
  -- sending every packet's time to work them out again in the browser.
  ${PERCENTILES.map(p => `AVG(latency_${p}) AS ${p}_latency`).join(', ')},
  AVG(COALESCE(packet_loss, 0)) AS avg_loss, MAX(COALESCE(packet_loss, 0)) AS max_loss, AVG(jitter) AS avg_jitter`;

const BUCKET_OF_SUMMARIES = `
  ${summed('readings')} AS samples, ${summed('answered')} AS answered, SUM(readings - failures) AS successes,
  ${summed('latency')} AS avg_latency, ${summed('latency_min')} AS min_latency, ${summed('latency_max')} AS max_latency,
  ${PERCENTILES.map(p => `${summed(`latency_${p}`)} AS ${p}_latency`).join(', ')},
  ${summed('packet_loss')} AS avg_loss, ${summed('packet_loss_max')} AS max_loss, ${summed('jitter')} AS avg_jitter`;

/** Each line's period in buckets of `width`, oldest first. Buckets nothing was measured in are left out. */
export async function readBuckets(database: Database, lines: readonly Line[], from: number, to: number, width: number): Promise<BucketRow[][]> {
  const grain = width % DAY_MS === 0 ? DAY_MS : width % HOUR_MS === 0 ? HOUR_MS : 0;
  return bucketsOver(database, lines, partsOf(await summaryState(database), from, to, grain), width);
}

export async function bucketsOver(database: Database, lines: readonly Line[], parts: readonly Part[], width: number): Promise<BucketRow[][]> {
  const found = await Promise.all(parts.map(part => {
    const readings = part.source === 'measurements';
    const at = { measurements: 'timestamp', hourly_readings: 'hour', daily_readings: 'day' }[part.source];
    return perLine<BucketRow>(database, lines, part, where =>
      `SELECT ${at} / ${width} * ${width} AS bucket_start, ${readings ? BUCKET_OF_READINGS : BUCKET_OF_SUMMARIES} FROM ${part.source} WHERE ${where} GROUP BY 1`);
  }));
  return lines.map((_, line) => joinBuckets(found.map(rows => rows.filter(row => row.line === line))));
}

// ─── Its figures ────────────────────────────────────────────────────────────

export interface FiguresRow {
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
  /** How many readings had at most as much loss as each of PACKET_LOSS_BANDS but the last. */
  within: number[];
}

export interface Figures extends FiguresRow {
  /** The 10th, 50th and 90th of a hundred, or null with nothing to take them from. */
  latency_spread: Array<number | null> | null;
  jitter_spread: Array<number | null> | null;
}

const FIGURES_OF_READINGS = `
  COUNT(*) AS total, COUNT(latency) AS answered,
  AVG(latency) AS avg_latency, MIN(COALESCE(latency_min, latency)) AS min_latency, MAX(COALESCE(latency_max, latency)) AS max_latency,
  AVG(jitter) AS avg_jitter, MIN(jitter) AS min_jitter, MAX(jitter) AS max_jitter,
  AVG(COALESCE(packet_loss, 0)) AS avg_loss, MIN(COALESCE(packet_loss, 0)) AS min_loss, MAX(COALESCE(packet_loss, 0)) AS max_loss,
  COUNT(*) FILTER (WHERE success = 0) AS failures, COUNT(*) FILTER (WHERE success = 1 AND packet_loss > 0) AS lossy,
  MAX(timestamp) AS last_probe, ARRAY[${WITHIN_BANDS}] AS within`;

const figuresOfSummaries = (last: string) => `
  ${summed('readings')} AS total, ${summed('answered')} AS answered,
  ${summed('latency')} AS avg_latency, ${summed('latency_min')} AS min_latency, ${summed('latency_max')} AS max_latency,
  ${summed('jitter')} AS avg_jitter, ${summed('jitter_min')} AS min_jitter, ${summed('jitter_max')} AS max_jitter,
  ${summed('packet_loss')} AS avg_loss, ${summed('packet_loss_min')} AS min_loss, ${summed('packet_loss_max')} AS max_loss,
  ${summed('failures')} AS failures, ${summed('lossy')} AS lossy, MAX(${last}) AS last_probe, ${summed('within')} AS within`;

const EXACT_SPREAD = 'percentile_cont(ARRAY[0.1, 0.5, 0.9]) WITHIN GROUP';
const SPREAD_OF = [0.1, 0.5, 0.9];

/** Each line's figures over a period, or undefined for one with nothing in it. */
export async function readFigures(database: Database, lines: readonly Line[], from: number, to: number): Promise<Array<Figures | undefined>> {
  const parts = partsOf(await summaryState(database), from, to, isLong(from, to) ? DAY_MS : 0);

  if (parts.every(part => part.source === 'measurements')) {
    const rows = (await Promise.all(parts.map(part => perLine<Figures>(database, lines, part, where =>
      `SELECT ${FIGURES_OF_READINGS}, ${EXACT_SPREAD} (ORDER BY latency) AS latency_spread, ${EXACT_SPREAD} (ORDER BY jitter) AS jitter_spread
       FROM measurements WHERE ${where}`)))).flat();
    return lines.map((_, line) => rows.find(row => row.line === line && row.total > 0));
  }

  return (await figuresOver(database, lines, parts)).map(each => withSpread(each.rows, each.latency, each.jitter));
}

/** What a line's figures are made of: a row for each part, and how many readings were in each step of the summaries' scale. */
export interface Making {
  rows: FiguresRow[];
  latency: Steps;
  jitter: Steps;
}

export async function figuresOver(database: Database, lines: readonly Line[], parts: readonly Part[]): Promise<Making[]> {
  const [steps, found] = await Promise.all([
    readSteps(database, lines, parts),
    Promise.all(parts.map(part => perLine<FiguresRow>(database, lines, part, where =>
      `SELECT ${part.source === 'measurements' ? FIGURES_OF_READINGS : figuresOfSummaries(part.source === 'daily_readings' ? 'last_at' : 'hour')} FROM ${part.source} WHERE ${where}`))),
  ]);
  return lines.map((_, line) => ({
    rows: found.flatMap(rows => rows.filter(row => row.line === line)),
    latency: steps.latency[line],
    jitter: steps.jitter[line],
  }));
}

/** The parts' figures as one, with their median and where most readings are; undefined with no readings. */
export function withSpread(rows: readonly FiguresRow[], latency: Steps, jitter: Steps): Figures | undefined {
  const figures = joinFigures(rows);
  return figures && { ...figures, latency_spread: percentilesOf('latency', latency, SPREAD_OF), jitter_spread: percentilesOf('jitter', jitter, SPREAD_OF) };
}

/** How many of each line's readings were in each step of the scale the summaries keep. */
async function readSteps(database: Database, lines: readonly Line[], parts: readonly Part[]): Promise<Record<Stepped, Steps[]>> {
  const steps = { latency: lines.map((): Steps => new Map()), jitter: lines.map((): Steps => new Map()) };
  await Promise.all(parts.flatMap(part => (['latency', 'jitter'] as const).map(async column => {
    const rows = await perLine<{ step: number; count: number }>(database, lines, part, where =>
      part.source === 'measurements'
        ? `SELECT ${stepOf(column)} AS step, COUNT(*) AS count FROM measurements WHERE ${where} AND ${column} IS NOT NULL GROUP BY 1`
        : stepsFrom(part.source, column, where));
    for (const { line, step, count } of rows) {
      const its = steps[column][line];
      its.set(step, (its.get(step) ?? 0) + count);
    }
  })));
  return steps;
}

// ─── Putting parts together ─────────────────────────────────────────────────

type Maybe = number | null;

const together = (a: Maybe, ofA: number, b: Maybe, ofB: number): Maybe =>
  a === null || ofA === 0 ? b : b === null || ofB === 0 ? a : (a * ofA + b * ofB) / (ofA + ofB);
const least = (a: Maybe, b: Maybe): Maybe => (a === null ? b : b === null ? a : Math.min(a, b));
const most = (a: Maybe, b: Maybe): Maybe => (a === null ? b : b === null ? a : Math.max(a, b));

function joinedBucket(a: BucketRow, b: BucketRow): BucketRow {
  const answered = (of: 'avg_latency' | 'avg_jitter' | `${(typeof PERCENTILES)[number]}_latency`) => together(a[of], a.answered, b[of], b.answered);
  return {
    bucket_start: a.bucket_start,
    samples: a.samples + b.samples,
    answered: a.answered + b.answered,
    successes: a.successes + b.successes,
    avg_latency: answered('avg_latency'),
    min_latency: least(a.min_latency, b.min_latency),
    max_latency: most(a.max_latency, b.max_latency),
    p10_latency: answered('p10_latency'),
    p25_latency: answered('p25_latency'),
    p50_latency: answered('p50_latency'),
    p75_latency: answered('p75_latency'),
    p90_latency: answered('p90_latency'),
    avg_loss: together(a.avg_loss, a.samples, b.avg_loss, b.samples),
    max_loss: most(a.max_loss, b.max_loss),
    avg_jitter: answered('avg_jitter'),
  };
}

/** One set of buckets, oldest first, from several. Two share at most the bucket where they meet. */
export function joinBuckets(sets: readonly BucketRow[][]): BucketRow[] {
  const joined = new Map<number, BucketRow>();
  for (const row of sets.flat()) {
    const other = joined.get(row.bucket_start);
    joined.set(row.bucket_start, other ? joinedBucket(other, row) : row);
  }
  return [...joined.values()].sort((a, b) => a.bucket_start - b.bucket_start);
}

/** The figures of several parts as one, or undefined where none of them has a reading. */
export function joinFigures(parts: readonly FiguresRow[]): FiguresRow | undefined {
  return parts.filter(part => part.total > 0).reduce<FiguresRow | undefined>((a, b) => a && {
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
  } || b, undefined);
}

// ─── As the pages are given them ────────────────────────────────────────────

/** To the microsecond, and a thousandth of a percent: the digits after that are noise, and most of what a chart weighs. */
const short = <T extends Maybe>(value: T): T => (value === null ? value : (Math.round(value * 1000) / 1000 as T));

export function bucketFrom(row: BucketRow, width: number): BucketedMeasurement {
  return {
    // Centre of the bucket: a point drawn at the left edge implies the
    // reading happened at a moment no measurement was taken.
    timestamp: new Date(row.bucket_start + width / 2),
    sampleCount: row.samples,
    latency: short(row.avg_latency),
    minLatency: short(row.min_latency),
    maxLatency: short(row.max_latency),
    p10Latency: short(row.p10_latency),
    p25Latency: short(row.p25_latency),
    p50Latency: short(row.p50_latency),
    p75Latency: short(row.p75_latency),
    p90Latency: short(row.p90_latency),
    packetLoss: short(row.avg_loss) ?? 0,
    maxPacketLoss: short(row.max_loss) ?? 0,
    jitter: short(row.avg_jitter),
    isOnline: row.successes > 0,
  };
}

export function statisticsFrom(targetId: string, figures: Figures): TargetStatistics {
  const { total } = figures;
  const [latencyP10, medianLatency, latencyP90] = figures.latency_spread ?? [null, null, null];
  const [jitterP10, medianJitter, jitterP90] = figures.jitter_spread ?? [null, null, null];
  return {
    targetId,
    sampleCount: total,
    avgLatency: figures.avg_latency,
    minLatency: figures.min_latency,
    maxLatency: figures.max_latency,
    medianLatency,
    latencyP10,
    latencyP90,
    packetLoss: figures.avg_loss ?? 0,
    minPacketLoss: figures.min_loss ?? 0,
    maxPacketLoss: figures.max_loss ?? 0,
    uptime: ((total - figures.failures) / total) * 100,
    lossyProbes: figures.lossy,
    failedProbes: figures.failures,
    lossBands: [...figures.within, total].map((within, band, all) => within - (all[band - 1] ?? 0)),
    lastProbe: figures.last_probe !== null ? new Date(figures.last_probe) : null,
    jitter: figures.avg_jitter,
    minJitter: figures.min_jitter,
    maxJitter: figures.max_jitter,
    medianJitter,
    jitterP10,
    jitterP90,
  };
}
