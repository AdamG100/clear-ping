import type { AlertCondition, AlertOperator } from '@/types/alert-rules'
import type { AlertMetric } from '@/types/probe'

/** What the Condition section holds, as the form keeps it. */
export interface RuleState {
  conditions: AlertCondition[]
  combine: 'any' | 'all' | 'atLeast'
  combineCount: number
  /** Held for minutes rather than readings in a row. */
  byMinutes: boolean
  minutes: number
  readings: number
  /** Clear after this long (in the unit of the duration); the duration itself when 0. */
  clearAfter: number
}

/** A common alert. Its metric and operator are what it is; its value and readings are what the person adjusts. */
export interface Preset {
  id: string
  label: string
  description: string
  metric: AlertMetric
  /** Left out when the metric's own direction is meant. */
  operator?: AlertOperator
  /** The value it starts on. */
  value: number
  readings: number
  /** What the value is called in the sentence under the cards; left out for a yes or no preset. */
  valueLabel?: string
}

export const PRESETS: Preset[] = [
  { id: 'unreachable', label: 'Stops responding', description: 'Tell me when a monitor stops answering.', metric: 'unreachable', value: 0, readings: 3 },
  { id: 'packetLoss', label: 'Packet loss', description: 'Tell me when a monitor drops more than a share of its packets.', metric: 'packetLoss', value: 5, readings: 3, valueLabel: 'Loss above' },
  { id: 'latency', label: 'Latency', description: "Tell me when a monitor's latency goes above a limit.", metric: 'latency', value: 200, readings: 3, valueLabel: 'Latency above' },
  { id: 'httpStatus', label: 'HTTP error', description: 'Tell me when a website answers with an error code.', metric: 'httpStatus', operator: 'gte', value: 500, readings: 3, valueLabel: 'HTTP status at or above' },
  { id: 'certExpiry', label: 'Certificate expiring', description: 'Tell me when a certificate is close to running out.', metric: 'certExpiry', value: 14, readings: 1, valueLabel: 'Certificate expires within' },
  { id: 'domainExpiry', label: 'Domain expiring', description: "Tell me when a domain's registration is close to running out.", metric: 'domainExpiry', value: 30, readings: 1, valueLabel: 'Domain expires within' },
  { id: 'cronMissed', label: 'Cron job missed', description: 'Tell me when a scheduled job skips a run.', metric: 'cronMissed', value: 0, readings: 1 },
]

/**
 * The preset a rule still is, or null once it has been built into something
 * else. A preset is a single condition of its metric and operator, any of one,
 * on the latest reading, with no clearing value and held in readings. What it is
 * compared with and how many readings in a row are the preset's adjustable parts.
 */
export function activePreset(state: RuleState): Preset | null {
  if (state.byMinutes || state.clearAfter > 0 || state.combine !== 'any' || state.conditions.length !== 1) return null
  const [condition] = state.conditions
  if ((condition.window ?? 1) > 1 || condition.clearThreshold !== undefined) return null
  return PRESETS.find(preset => preset.metric === condition.metric && (preset.operator ?? null) === (condition.operator ?? null)) ?? null
}

/** The rule a preset makes: its value and readings, everything else as a fresh rule. */
export function stateOfPreset(preset: Preset, from: RuleState, value = preset.value, readings = preset.readings): RuleState {
  return {
    ...from,
    conditions: [{ metric: preset.metric, threshold: value, ...(preset.operator ? { operator: preset.operator } : {}) }],
    combine: 'any',
    byMinutes: false,
    readings,
    clearAfter: 0,
  }
}
