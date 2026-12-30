import { lossBandIndex, PACKET_LOSS_BANDS } from '../charts/packet-loss-colors';
import type { ResolverRound, ResolverSeries } from '../charts/dns-resolver-series';
import { resolverLabel, resolverOfReading } from '../probes/dns/resolvers';
import { highest, lowest, mean, median } from '../probes/metrics';
import type { DnsResolver, DnsResolverReading } from '@/types/probe';
import type { Database } from './connection';
import { bucketFrom, bucketsOver, figuresOver, joinBuckets, partsOf, statisticsFrom, withSpread, type BucketRow, type FiguresRow, type Line, type Making, type Part } from './history';
import { DAY_MS, stepFor, summaryState, type Steps } from './summaries';

/**
 * A long period of a DNS monitor's resolvers, a line for each.
 *
 * How each resolver did is kept as text beside every reading, and going through
 * months of that takes seconds. The days that are over are read from their
 * summaries instead, and only the ends of the period from the readings, which
 * charts/dns-resolver-series.ts does for the whole of a short one.
 */
export async function readResolverSeries(
  database: Database,
  line: Line,
  resolvers: readonly DnsResolver[],
  period: { from: number; to: number; width: number },
  /** The readings of a stretch of the period. */
  read: (from: number, to: number) => Promise<ResolverRound[]>
): Promise<ResolverSeries[]> {
  const { from, to, width } = period;
  const parts = partsOf(await summaryState(database), from, to, DAY_MS);
  const past = parts.filter(part => part.source !== 'measurements');

  const [rounds, names] = await Promise.all([
    Promise.all(parts.filter(part => part.source === 'measurements').map(part => read(part.from, part.to))),
    namesIn(database, line, past),
  ]);
  const lines = names.map(resolver => ({ ...line, resolver }));
  const drawn = past.map((part): Part => (part.source === 'daily_readings' && width % DAY_MS !== 0 ? { ...part, source: 'hourly_readings' } : part));
  const [buckets, makings] = await Promise.all([bucketsOver(database, lines, drawn, width), figuresOver(database, lines, past)]);

  // In the list's order from the start, so that is the order they come out in.
  const found = new Map<string, { label: string; buckets: BucketRow[][]; making: Making }>();
  const put = (reading: Pick<DnsResolverReading, 'label' | 'protocol' | 'server'>) => {
    const current = resolverOfReading(reading as DnsResolverReading, resolvers);
    const key = current ? `listed:${resolvers.indexOf(current)}` : `gone:${reading.label}`;
    let its = found.get(key);
    if (!its) found.set(key, (its = { label: current ? resolverLabel(current) : reading.label, buckets: [], making: { rows: [], latency: new Map(), jitter: new Map() } }));
    return its;
  };
  names.forEach((name, at) => {
    const its = put(JSON.parse(name));
    its.buckets.push(buckets[at]);
    its.making.rows.push(...makings[at].rows);
    addSteps(its.making.latency, makings[at].latency);
  });

  const seen = new Map<ReturnType<typeof put>, Array<{ timestamp: number; reading: DnsResolverReading }>>();
  for (const { timestamp, readings } of rounds.flat()) {
    for (const reading of readings) {
      const its = put(reading);
      const list = seen.get(its);
      if (list) list.push({ timestamp, reading });
      else seen.set(its, [{ timestamp, reading }]);
    }
  }
  for (const [its, readings] of seen) {
    const starts = Map.groupBy(readings, each => Math.floor(each.timestamp / width) * width);
    its.buckets.push([...starts].map(([start, inIt]) => bucketOf(start, inIt.map(each => each.reading))));
    its.making.rows.push(figuresOf(readings));
    addSteps(its.making.latency, new Map([...Map.groupBy(answersOf(readings.map(each => each.reading)), latency => stepFor('latency', latency))].map(([step, values]) => [step, values.length])));
  }

  const place = (key: string) => (key.startsWith('listed:') ? Number(key.slice(7)) : resolvers.length);
  return [...found].sort(([a], [b]) => place(a) - place(b)).flatMap(([, { label, buckets, making }]) => {
    const figures = withSpread(making.rows, making.latency, making.jitter);
    return figures ? [{ label, buckets: joinBuckets(buckets).map(row => bucketFrom(row, width)), statistics: statisticsFrom(line.targetId, figures) }] : [];
  });
}

/** Every resolver there is a summary of in these stretches of time. */
async function namesIn(database: Database, line: Line, parts: readonly Part[]): Promise<string[]> {
  if (parts.length === 0) return [];
  const rows = await database.all<{ resolver: string }>(
    `SELECT DISTINCT resolver FROM daily_readings
     WHERE target_id = ? ${line.probe ? 'AND probe = ?' : ''} AND resolver <> '' AND day >= ? AND day < ?`,
    [line.targetId, ...(line.probe ? [line.probe] : []), Math.floor(parts[0].from / DAY_MS) * DAY_MS, parts[parts.length - 1].to]
  );
  return rows.map(row => row.resolver).sort();
}

function addSteps(to: Steps, more: Steps): void {
  for (const [step, count] of more) to.set(step, (to.get(step) ?? 0) + count);
}

const answersOf = (readings: readonly DnsResolverReading[]) => readings.map(reading => reading.latency).filter((latency): latency is number => latency !== null);

function bucketOf(start: number, readings: readonly DnsResolverReading[]): BucketRow {
  const answers = answersOf(readings);
  const losses = readings.map(reading => reading.loss);
  return {
    bucket_start: start,
    samples: readings.length,
    answered: answers.length,
    successes: answers.length,
    avg_latency: mean(answers),
    min_latency: lowest(answers),
    max_latency: highest(answers),
    p10_latency: null,
    p25_latency: null,
    // One time is kept for a resolver in each reading, so the middle of them is all there is to draw.
    p50_latency: median(answers),
    p75_latency: null,
    p90_latency: null,
    avg_loss: mean(losses),
    max_loss: highest(losses),
    avg_jitter: null,
  };
}

function figuresOf(seen: ReadonlyArray<{ timestamp: number; reading: DnsResolverReading }>): FiguresRow {
  const readings = seen.map(each => each.reading);
  const bucket = bucketOf(0, readings);
  const bands = PACKET_LOSS_BANDS.map(() => 0);
  for (const reading of readings) bands[lossBandIndex(reading.latency === null ? 100 : reading.loss)]++;
  let sum = 0;
  return {
    total: bucket.samples,
    answered: bucket.answered,
    avg_latency: bucket.avg_latency,
    min_latency: bucket.min_latency,
    max_latency: bucket.max_latency,
    avg_jitter: null,
    min_jitter: null,
    max_jitter: null,
    avg_loss: bucket.avg_loss,
    min_loss: lowest(readings.map(reading => reading.loss)),
    max_loss: bucket.max_loss,
    failures: bucket.samples - bucket.answered,
    lossy: readings.filter(reading => reading.latency !== null && reading.loss > 0).length,
    last_probe: seen[seen.length - 1].timestamp,
    within: bands.slice(0, -1).map(count => (sum += count)),
  };
}
