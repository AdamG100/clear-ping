import { blacklistById } from '../probes/blacklist/lists'
import { blacklistStanding, hitsOf, resultsOf } from '../probes/blacklist/standing'
import type { OverviewBlacklists } from '@/types/overview'
import type { LatestMeasurement, Target } from '@/types/probe'

/**
 * Where the blacklist checks stand, for the overview, from each one's newest
 * reading. Pure: the targets and readings are handed in. A check with no
 * reading counts as not checked yet, never as clean, and a paused one is left out.
 */
export function summarizeBlacklists(
  targets: Pick<Target, 'id' | 'name' | 'status'>[],
  latest: Record<string, Pick<LatestMeasurement, 'details'> | undefined>,
  sndsKeySet: boolean
): OverviewBlacklists | null {
  const running = targets.filter(target => target.status !== 'paused')
  if (running.length === 0) return null

  let unchecked = 0
  const silent = new Set<string>()
  const snds = { blocked: 0, red: 0, yellow: 0 }
  const listed: OverviewBlacklists['listed'] = []

  for (const target of running) {
    const reading = latest[target.id]?.details?.blacklist
    const standing = blacklistStanding(reading)
    if (standing.state === 'unchecked') {
      unchecked += 1
      continue
    }
    const results = resultsOf(reading)
    for (const result of results) {
      if (result.state === 'unanswered') silent.add(result.list)
    }
    const on = results.filter(result => result.state === 'listed')
    for (const result of on) {
      if (result.list === 'snds-blocked') snds.blocked += hitsOf(result)
      else if (result.list === 'snds-red') snds.red += hitsOf(result)
      else if (result.list === 'snds-yellow') snds.yellow += hitsOf(result)
    }
    if (on.length > 0) {
      listed.push({
        targetId: target.id,
        name: target.name,
        lists: on.length,
        listNames: on.map(result => blacklistById(result.list)?.name ?? result.list),
      })
    }
  }

  listed.sort((a, b) => b.lists - a.lists || a.name.localeCompare(b.name))
  return { checks: running.length, unchecked, notAnswering: silent.size, listed, snds: sndsKeySet ? snds : null }
}
