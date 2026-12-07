import { isMeaningfulLoss } from '@/lib/charts/packet-loss-colors'
import type { SustainedLoss } from '@/types/probe'

/**
 * When a monitor counts as losing packets: not on one bad reading, and not
 * because one of several probes sees it.
 *
 * - A probe is losing when each of its last `LOSS_READINGS_IN_A_ROW` readings
 *   lost packets above the noise floor, or got no reply at all.
 * - A monitor is degraded when more than half of the probes that are
 *   reporting are losing.
 *
 * This decides the status word and the counts (Monitors page, sidebar badge,
 * Overview). The monitor's own page and charts show the raw readings.
 */
export const LOSS_READINGS_IN_A_ROW = 3

/** One reading, as much of it as this needs. A dual-stack probe has a line for each family. */
export interface LossReading {
  probe: string
  /** Null for a probe that is not measured by family. */
  family: number | null
  timestamp: number
  packetLoss: number
  success: boolean
}

const lostPackets = (reading: LossReading) => !reading.success || isMeaningfulLoss(reading.packetLoss)

/** Counts the probes of one monitor that are losing, from their recent readings (any order). */
export function sustainedLoss(readings: LossReading[]): SustainedLoss {
  // A line is one probe, one family: its own run of readings.
  const lines = new Map<string, Map<number | null, LossReading[]>>()
  for (const reading of readings) {
    const ofProbe = lines.get(reading.probe) ?? new Map<number | null, LossReading[]>()
    ofProbe.set(reading.family, [...(ofProbe.get(reading.family) ?? []), reading])
    lines.set(reading.probe, ofProbe)
  }

  let losing = 0
  for (const ofProbe of lines.values()) {
    // Readings from before the probe was measured by family are old: they
    // say nothing once the families have their own.
    const families = [...ofProbe.keys()].filter(family => family !== null || ofProbe.size === 1)
    const anyLine = families.some(family => {
      const newest = ofProbe.get(family)!.sort((a, b) => b.timestamp - a.timestamp).slice(0, LOSS_READINGS_IN_A_ROW)
      return newest.length === LOSS_READINGS_IN_A_ROW && newest.every(lostPackets)
    })
    if (anyLine) losing++
  }
  return { losing, reporting: lines.size }
}

/** More than half of the reporting probes are losing. */
export function isDegraded(loss: SustainedLoss | undefined): boolean {
  return !!loss && loss.reporting > 0 && loss.losing * 2 > loss.reporting
}

/** "Losing packets from 1 of 3 probes": said when some probes lose packets but not enough to call it degraded. */
export function describeMinorityLoss(loss: SustainedLoss | undefined): string | null {
  if (!loss || loss.losing === 0 || isDegraded(loss)) return null
  return `Losing packets from ${loss.losing} of ${loss.reporting} probes`
}
