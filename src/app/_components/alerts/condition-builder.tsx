'use client'

import { Plus, X } from 'lucide-react'
import { Button } from '@/components/arc/button/button'
import { NumberField } from '@/components/arc/number-field/number-field'
import { Select } from '@/components/arc/select/select'
import { SegmentedField } from '@/components/segmented-field'
import { OPERATOR_WORDS } from '@/lib/alerts/delivery'
import { operatorOf } from '@/lib/alerts/rules'
import type { AlertCombine, AlertCondition, AlertOperator } from '@/types/alert-rules'
import { ALERT_METRIC_LABELS, YES_NO_ALERT_METRICS, type AlertMetric } from '@/types/probe'

/** What the "Alert when" section holds, as the form keeps it. */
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

export const MAX_CONDITIONS = 6

export const DEFAULT_THRESHOLD: Record<AlertMetric, number> = { packetLoss: 5, latency: 200, jitter: 50, unreachable: 0, certExpiry: 14, domainExpiry: 30, httpStatus: 500, players: 1, cronMissed: 0 }
const DEFAULT_OPERATOR: Partial<Record<AlertMetric, AlertOperator>> = { httpStatus: 'gte' }

const ORDER: AlertMetric[] = ['unreachable', 'packetLoss', 'latency', 'jitter', 'httpStatus', 'cronMissed', 'players', 'certExpiry', 'domainExpiry']
const METRIC_NAMES: Record<AlertMetric, string> = {
  unreachable: 'Stops responding',
  packetLoss: 'Packet loss',
  latency: 'Latency',
  jitter: 'Jitter',
  httpStatus: 'HTTP status',
  cronMissed: 'Cron job missed a run',
  players: 'Players online',
  certExpiry: 'Days until the certificate expires',
  domainExpiry: 'Days until the domain expires',
}

/** The operators that mean something for a metric. */
function operatorsFor(metric: AlertMetric): AlertOperator[] {
  if (YES_NO_ALERT_METRICS.includes(metric)) return []
  return metric === 'httpStatus' || metric === 'players' ? ['gt', 'gte', 'lt', 'lte', 'eq', 'neq'] : ['gt', 'gte', 'lt', 'lte']
}

export interface Preset {
  label: string
  conditions: AlertCondition[]
  readings: number
}

/** A starting point for the builder: picking one replaces the conditions, and everything stays editable. */
export const PRESETS: Preset[] = [
  { label: 'Stops responding', conditions: [{ metric: 'unreachable', threshold: 0 }], readings: 3 },
  { label: 'Loss above 5%', conditions: [{ metric: 'packetLoss', threshold: 5 }], readings: 3 },
  { label: 'Latency above 200 ms', conditions: [{ metric: 'latency', threshold: 200 }], readings: 3 },
  { label: 'HTTP error (5xx)', conditions: [{ metric: 'httpStatus', threshold: 500, operator: 'gte' }], readings: 3 },
  { label: 'Certificate expires within 14 days', conditions: [{ metric: 'certExpiry', threshold: 14 }], readings: 1 },
  { label: 'Domain expires within 30 days', conditions: [{ metric: 'domainExpiry', threshold: 30 }], readings: 1 },
  { label: 'Cron job missed a run', conditions: [{ metric: 'cronMissed', threshold: 0 }], readings: 1 },
]

const same = (a: AlertCondition[], b: AlertCondition[]) => JSON.stringify(a) === JSON.stringify(b)

/** The preset the rule still is, or null once it has been edited. */
export function activePreset(state: RuleState): Preset | null {
  if (state.byMinutes || state.clearAfter > 0 || state.combine !== 'any') return null
  return PRESETS.find(preset => preset.readings === state.readings && same(preset.conditions, state.conditions.map(each => ({ metric: each.metric, threshold: each.threshold, ...(each.operator ? { operator: each.operator } : {}) })))) ?? null
}

export function stateOfPreset(preset: Preset, from: RuleState): RuleState {
  return { ...from, conditions: preset.conditions.map(each => ({ ...each })), combine: 'any', byMinutes: false, readings: preset.readings, clearAfter: 0 }
}

/** The condition list and duration an alert has, as the form keeps them. */
export function ruleStateOf(alert: {
  metric: AlertMetric; threshold: number; conditions?: AlertCondition[]; combine?: AlertCombine; forMinutes?: number; clearAfter?: number; consecutiveProbes: number
}): RuleState {
  const combine = alert.combine
  return {
    conditions: alert.conditions && alert.conditions.length > 0 ? alert.conditions.map(each => ({ ...each })) : [{ metric: alert.metric, threshold: alert.threshold }],
    combine: combine === undefined || combine === 'any' ? 'any' : combine === 'all' ? 'all' : 'atLeast',
    combineCount: typeof combine === 'object' ? combine.atLeast : 2,
    byMinutes: !!alert.forMinutes,
    minutes: alert.forMinutes || 5,
    readings: alert.consecutiveProbes,
    clearAfter: alert.clearAfter ?? 0,
  }
}

/** What the rule adds to an alert's payload. */
export function ruleStateFields(state: RuleState) {
  const conditions = state.conditions.map(each => (YES_NO_ALERT_METRICS.includes(each.metric) ? { metric: each.metric, threshold: 0 } : each))
  return {
    conditions,
    metric: conditions[0].metric,
    threshold: conditions[0].threshold,
    combine: state.combine === 'atLeast' ? { atLeast: state.combineCount } : state.combine,
    consecutiveProbes: state.byMinutes ? 1 : state.readings,
    forMinutes: state.byMinutes ? state.minutes : null,
    clearAfter: state.clearAfter > 0 ? state.clearAfter : null,
  }
}

function ConditionRow({
  index,
  condition,
  onChange,
  onRemove,
  removable,
}: {
  index: number
  condition: AlertCondition
  onChange: (condition: AlertCondition) => void
  onRemove: () => void
  removable: boolean
}) {
  const yesNo = YES_NO_ALERT_METRICS.includes(condition.metric)
  const operators = operatorsFor(condition.metric)
  const operator = operatorOf(condition)
  const labels = ALERT_METRIC_LABELS[condition.metric]
  const comparing = operator !== 'eq' && operator !== 'neq'
  const windowed = (condition.window ?? 1) > 1
  const set = (changes: Partial<AlertCondition>) => onChange({ ...condition, ...changes })

  return (
    <li className="space-y-3 rounded-2xl border border-border bg-background p-3">
      <div className="flex flex-wrap items-end gap-3">
        <div className="min-w-48 flex-1">
          <Select
            label={index === 0 ? 'When' : `And ${index + 1}`}
            value={condition.metric}
            onValueChange={value => {
              const metric = value as AlertMetric
              onChange({ metric, threshold: DEFAULT_THRESHOLD[metric], ...(DEFAULT_OPERATOR[metric] ? { operator: DEFAULT_OPERATOR[metric] } : {}), ...(condition.window ? { window: condition.window } : {}) })
            }}
            options={ORDER.map(metric => ({ value: metric, label: METRIC_NAMES[metric] }))}
          />
        </div>
        {!yesNo && (
          <>
            <div className="w-44">
              <Select
                label="Is"
                value={operator}
                onValueChange={value => set({ operator: value === (labels.comparison === 'below' ? 'lt' : 'gt') ? undefined : (value as AlertOperator) })}
                options={operators.map(each => ({ value: each, label: OPERATOR_WORDS[each] }))}
              />
            </div>
            <div className="w-40">
              <NumberField
                label="Value"
                suffix={labels.unit}
                min={0}
                max={100000}
                step={1}
                formatOptions={{ maximumFractionDigits: 1 }}
                value={condition.threshold}
                onValueChange={value => set({ threshold: value })}
              />
            </div>
          </>
        )}
        {removable && (
          <Button type="button" variant="ghost" size="sm" aria-label={`Remove condition ${index + 1}`} onClick={onRemove}>
            <X size={16} strokeWidth={1.75} aria-hidden="true" />
          </Button>
        )}
      </div>
      {!yesNo && (
        <div className="flex flex-wrap items-end gap-3">
          <div className="w-56">
            <Select
              label="Judged on"
              value={windowed ? 'mean' : 'latest'}
              onValueChange={value => set({ window: value === 'mean' ? 5 : undefined })}
              options={[{ value: 'latest', label: 'The latest reading' }, { value: 'mean', label: 'The mean of the last readings' }]}
            />
          </div>
          {windowed && (
            <div className="w-36">
              <NumberField label="Readings" min={2} max={100} value={condition.window ?? 5} onValueChange={value => set({ window: value })} />
            </div>
          )}
          {comparing && (
            <div className="w-44">
              <NumberField
                label="Clears at (optional)"
                suffix={labels.unit}
                min={0}
                max={100000}
                value={condition.clearThreshold ?? 0}
                onValueChange={value => set({ clearThreshold: value > 0 ? value : undefined })}
              />
            </div>
          )}
        </div>
      )}
    </li>
  )
}

/**
 * The rule as a builder: one to six conditions, how they add up, how long they
 * must hold, and when it clears. The presets above it fill the rows in.
 */
export function ConditionBuilder({ state, onChange }: { state: RuleState; onChange: (state: RuleState) => void }) {
  const set = (changes: Partial<RuleState>) => onChange({ ...state, ...changes })
  const preset = activePreset(state)
  const several = state.conditions.length > 1
  const unit = state.byMinutes ? ' minutes' : ' readings'

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2" role="group" aria-label="Common alerts">
        {PRESETS.map(each => (
          <Button key={each.label} type="button" size="sm" variant={preset === each ? 'primary' : 'secondary'} aria-pressed={preset === each} onClick={() => onChange(stateOfPreset(each, state))}>
            {each.label}
          </Button>
        ))}
        {!preset && (
          <Button type="button" size="sm" variant="primary" aria-pressed disabled>
            Custom
          </Button>
        )}
      </div>

      <ul className="space-y-3">
        {state.conditions.map((condition, index) => (
          <ConditionRow
            key={index}
            index={index}
            condition={condition}
            removable={several}
            onChange={next => set({ conditions: state.conditions.map((each, at) => (at === index ? next : each)) })}
            onRemove={() => set({ conditions: state.conditions.filter((_, at) => at !== index) })}
          />
        ))}
      </ul>
      {state.conditions.length < MAX_CONDITIONS && (
        <Button type="button" variant="secondary" size="sm" onClick={() => set({ conditions: [...state.conditions, { metric: 'latency', threshold: DEFAULT_THRESHOLD.latency }] })}>
          <Plus size={16} strokeWidth={1.75} aria-hidden="true" />
          Add a condition
        </Button>
      )}

      {several && (
        <div className="grid items-end gap-4 sm:grid-cols-2">
          <SegmentedField
            label="Fire when"
            value={state.combine}
            onValueChange={value => set({ combine: value as RuleState['combine'] })}
            options={[{ value: 'any', label: 'Any hold' }, { value: 'all', label: 'All hold' }, { value: 'atLeast', label: 'At least N' }]}
          />
          {state.combine === 'atLeast' && (
            <NumberField label="At least this many" min={1} max={state.conditions.length} value={state.combineCount} onValueChange={value => set({ combineCount: value })} />
          )}
        </div>
      )}

      <div className="grid items-start gap-4 sm:grid-cols-2">
        <SegmentedField
          label="Hold for"
          value={state.byMinutes ? 'minutes' : 'readings'}
          onValueChange={value => set({ byMinutes: value === 'minutes' })}
          options={[{ value: 'readings', label: 'Readings in a row' }, { value: 'minutes', label: 'Minutes' }]}
        />
        {state.byMinutes ? (
          <NumberField label="Fire after it has held for" suffix=" minutes" min={1} max={10080} value={state.minutes} onValueChange={value => set({ minutes: value })} />
        ) : (
          <NumberField label="For this many readings in a row" min={1} max={100} value={state.readings} onValueChange={value => set({ readings: value })} />
        )}
        <NumberField label="Clear after (0 for as long as it took to fire)" suffix={unit} min={0} max={10080} value={state.clearAfter} onValueChange={value => set({ clearAfter: value })} />
      </div>
    </div>
  )
}
