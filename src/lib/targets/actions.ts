import { randomUUID } from 'crypto';
import type { ProbeMeasurement, ProbeResult, Target, TargetDefinition } from '@/types/probe';
import { createTarget, getAllTargets, setResolvedAddress, storeMeasurement } from '../db/database';
import { runProbes } from '../probe-agents/client';
import { measurementFrom, worstOf } from '../probes/result';
import { isNotRecorded } from '../probes/unrecorded';
import { getScheduler } from '../scheduler';
import { Slots } from '../slots';
import { agentIdOf, primaryProbeOf, probeOf } from './probes';
import { recordPairRound } from './store';
import type { ProbeId } from '@/types/probe-agent';

/**
 * Things done to targets that more than one door leads to.
 *
 * A list of targets arrives from a share link through the API and from an
 * assistant through the MCP server, and a probe is asked for now from the
 * page and from an assistant alike. What happens is here, once, so that
 * neither door does it a little differently from the other.
 */

/**
 * Add targets that have already been checked, after everything that is here
 * already and in the order given. They are probed from the scheduler's next
 * pass, which this brings on.
 */
export async function addTargets(
  definitions: (TargetDefinition & { probes?: ProbeId[] })[],
  options: { probeAgentId?: string | null; probes?: ProbeId[] } = {}
): Promise<Target[]> {
  const existing = await getAllTargets();
  let sortOrder = Math.max(-1, ...existing.map(target => target.sortOrder ?? 0)) + 1;

  // Where they are measured from: the probes named, or the one probe agent an older caller names.
  const probes = options.probes?.length ? options.probes : [probeOf(options.probeAgentId)];
  const created: Target[] = [];
  for (const { probes: own, ...definition } of definitions) {
    // A monitor that names its own probes, as one imported from a file does, keeps them.
    const these = own?.length ? own : probes;
    created.push(
      await createTarget({
        id: randomUUID(),
        ...definition,
        status: 'active',
        sortOrder: sortOrder++,
        probeAgentId: agentIdOf(these[0]),
        probes: these.map((id, position) => ({ id, position })),
      })
    );
  }

  // Once, for all of them.
  await getScheduler().reloadTargets();
  return created;
}

export interface ProbedNow {
  /** The round as a whole, which for a target probed over both families is the worse of the two. */
  result: ProbeResult;
  /** One result, or one for each address family. */
  results: ProbeResult[];
  measurements: ProbeMeasurement[];
}

/**
 * Probe a target now, outside its schedule, and keep the reading like any
 * other. From its probe agent if it has one; a ProbeAgentUnavailableError
 * means nothing was taken or kept.
 */
/** Asked to take a reading of something that reports in and is not measured. */
export class NotMeasuredError extends Error {}

/** Asked again for a registry lookup sooner than one is worth. */
export class TooSoonError extends Error {}

/** A domain is looked up by a registry that is not ours: one manual lookup of it a minute is plenty. */
export const DOMAIN_LOOKUP_GAP_MS = 60_000;
/** The blocklists ban whoever asks too often, so a manual check of one monitor waits longer. */
export const BLACKLIST_LOOKUP_GAP_MS = 5 * 60_000;
const lastDomainLookup = new Map<string, number>();

/** For the tests: forget the lookups made. */
export function forgetDomainLookups(): void {
  lastDomainLookup.clear();
}

export function probeNow(target: Target, probes: ProbeId[] = [primaryProbeOf(target)]): Promise<ProbedNow> {
  if (target.probeType === 'heartbeat') {
    return Promise.reject(new NotMeasuredError('A cron job is not measured: it is heard when the job calls its URL'));
  }
  if (target.probeType === 'domainExpiry' || target.probeType === 'blacklist') {
    const gap = target.probeType === 'blacklist' ? BLACKLIST_LOOKUP_GAP_MS : DOMAIN_LOOKUP_GAP_MS;
    const now = Date.now();
    const last = lastDomainLookup.get(target.id);
    const running = [...roundsRunning.keys()].some(key => key.startsWith(`${target.id}:`));
    if (!running && last !== undefined && now - last < gap) {
      const ago = Math.max(1, Math.round((now - last) / 1000));
      return Promise.reject(new TooSoonError(target.probeType === 'blacklist'
        ? `The blocklists were asked ${ago} seconds ago. Wait ${Math.ceil((gap - (now - last)) / 60_000)} minutes before asking again`
        : `The registration was looked up ${ago} seconds ago. Wait a minute before asking again`));
    }
    if (!running) lastDomainLookup.set(target.id, now);
  }
  // The same round asked for again while it runs is that round, not another.
  const key = `${target.id}:${[...probes].sort().join(',')}`;
  const running = roundsRunning.get(key);
  if (running) return running;
  const round = rounds.run(() => takeRound(target, probes)).finally(() => roundsRunning.delete(key));
  roundsRunning.set(key, round);
  return round;
}

const roundsRunning = new Map<string, Promise<ProbedNow>>();
/** Readings asked for by hand that are taken at once; as many as the scheduler takes of a kind. */
const MAX_ROUNDS = 8;
const rounds = new Slots(MAX_ROUNDS);

async function takeRound(target: Target, probes: ProbeId[]): Promise<ProbedNow> {
  // One round from each probe asked for, side by side; the first to fail
  // because its probe agent is down says so, and nothing is kept for any.
  const rounds = await Promise.all(
    probes.map(async probe => {
      const startedAt = Date.now();
      return { probe, startedAt, results: await runProbes(target, probe) };
    })
  );

  const all: ProbeResult[] = [];
  const measurements: ProbeMeasurement[] = [];
  for (const { probe, startedAt, results } of rounds) {
    // Counts as this interval's reading, so the scheduled one is not taken too.
    getScheduler().noteProbed(target.id, startedAt, probe);
    // What a lookup could not find out is told to whoever asked and not kept, as a scheduled one is not.
    const stored = results.filter(result => !isNotRecorded(result)).map(result => measurementFrom(result));
    for (const measurement of stored) await storeMeasurement(measurement);
    await recordPairRound(
      target.id,
      probe,
      startedAt,
      results.flatMap(result => (result.resolvedAddress ? [{ family: result.family, address: result.resolvedAddress }] : []))
    );

    const resolved = worstOf(results).resolvedAddress;
    if (resolved && probe === primaryProbeOf(target)) await setResolvedAddress(target.id, resolved);
    all.push(...results);
    measurements.push(...stored);
  }

  return { result: worstOf(all), results: all, measurements };
}
