'use client'

import { CalendarClock, Clock, Globe, Percent, Plus, ShieldCheck, Timer, WifiOff, X, type LucideIcon } from 'lucide-react'
import { useState } from 'react'
import { Button } from '@/components/arc/button/button'
import { NumberField } from '@/components/arc/number-field/number-field'
import { RadioCards } from '@/components/arc/radio-cards/radio-cards'
import { Select } from '@/components/arc/select/select'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/arc/tabs/tabs'
import { SegmentedField } from '@/components/segmented-field'
import { OPERATOR_WORDS } from '@/lib/alerts/delivery'
import { activePreset, PRESETS, stateOfPreset, type RuleState } from '@/lib/alerts/presets'
import { operatorOf } from '@/lib/alerts/rules'
import { METRIC_SCALES } from '@/lib/alerts/slider-scales'
import type { AlertCombine, AlertCondition, AlertOperator } from '@/types/alert-rules'
import { ALERT_METRIC_LABELS, YES_NO_ALERT_METRICS, type AlertMetric } from '@/types/probe'
import { ValueSlider } from './value-slider'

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
  cronMissed: 'Missed cron run',
  players: 'Players online',
  certExpiry: 'Certificate days left',
  domainExpiry: 'Domain days left',
}

/** The operators that mean something for a metric. */
function operatorsFor(metric: AlertMetric): AlertOperator[] {
  if (YES_NO_ALERT_METRICS.includes(metric)) return []
  return metric === 'httpStatus' || metric === 'players' ? ['gt', 'gte', 'lt', 'lte', 'eq', 'neq'] : ['gt', 'gte', 'lt', 'lte']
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
    <li className="space-y-4 rounded-2xl border border-border bg-background p-4">
      <div className="flex flex-wrap items-end gap-x-4 gap-y-3">
        <div className="min-w-56 flex-1">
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
          </>
        )}
        {removable && (
          <Button type="button" variant="ghost" size="sm" aria-label={`Remove condition ${index + 1}`} onClick={onRemove}>
            <X size={16} strokeWidth={1.75} aria-hidden="true" />
          </Button>
        )}
      </div>
      {!yesNo && <ValueSlider label="Value" value={condition.threshold} onValueChange={value => set({ threshold: value })} scale={METRIC_SCALES[condition.metric]} suffix={labels.unit} />}
      {!yesNo && (
        <div className="space-y-4">
          <div className="w-64 max-w-full">
            <Select
              label="Judged on"
              value={windowed ? 'mean' : 'latest'}
              onValueChange={value => set({ window: value === 'mean' ? 5 : undefined })}
              options={[{ value: 'latest', label: 'The latest reading' }, { value: 'mean', label: 'The mean of the last readings' }]}
            />
          </div>
          {windowed && (
            <ValueSlider label="Readings averaged" hint="The mean of this many latest readings is compared." value={condition.window ?? 5} onValueChange={value => set({ window: value })} scale={{ min: 2, max: 50, step: 1 }} min={2} max={100} decimals={0} />
          )}
          {comparing && (
            <ValueSlider
              label="Clears at"
              hint="Optional. 0 clears at the same value it fires at."
              value={condition.clearThreshold ?? 0}
              onValueChange={value => set({ clearThreshold: value > 0 ? value : undefined })}
              scale={METRIC_SCALES[condition.metric]}
              suffix={labels.unit}
            />
          )}
        </div>
      )}
    </li>
  )
}

const PRESET_ICONS: Record<string, LucideIcon> = {
  unreachable: WifiOff,
  packetLoss: Percent,
  latency: Timer,
  httpStatus: Globe,
  certExpiry: ShieldCheck,
  domainExpiry: CalendarClock,
  cronMissed: Clock,
}

/** The common alerts as cards, and the one value of the chosen one as a sentence to adjust. */
function PresetsTab({ state, onChange }: { state: RuleState; onChange: (state: RuleState) => void }) {
  const preset = activePreset(state)
  const custom = !preset
  const scale = preset ? METRIC_SCALES[preset.metric] : null
  return (
    <div className="space-y-4">
      <RadioCards
        aria-label="Common alerts"
        minColumnWidth={260}
        style={{ gridAutoRows: "1fr" }}
        value={preset?.id ?? null}
        onValueChange={id => {
          const next = PRESETS.find(each => each.id === id)
          if (next) onChange(stateOfPreset(next, state))
        }}
        options={PRESETS.map(each => {
          const Icon = PRESET_ICONS[each.id]
          return { value: each.id, label: each.label, description: each.description, icon: <Icon size={18} strokeWidth={1.75} aria-hidden="true" /> }
        })}
      />
      {custom && <p className="text-sm text-muted-foreground">This alert is built by hand. Picking one of these replaces it; the Custom tab keeps it as it is.</p>}
      {preset && scale && (
        <div className="space-y-4 rounded-2xl border border-border bg-background p-4">
          {preset.valueLabel && (
            <ValueSlider
              label={preset.valueLabel}
              value={state.conditions[0].threshold}
              onValueChange={value => onChange(stateOfPreset(preset, state, value, state.readings))}
              scale={scale}
              suffix={ALERT_METRIC_LABELS[preset.metric].unit}
            />
          )}
          <ValueSlider
            label="Readings in a row"
            value={state.readings}
            onValueChange={value => onChange({ ...state, readings: value })}
            scale={{ min: 1, max: 20, step: 1 }}
            min={1}
            max={100}
            decimals={0}
          />
        </div>
      )}
    </div>
  )
}

/**
 * The rule, two ways: common alerts to pick and adjust, or a builder of one to
 * six conditions, how they add up, how long they must hold, and when it
 * clears. Moving to the builder keeps what was chosen.
 */
export function ConditionBuilder({ state, onChange }: { state: RuleState; onChange: (state: RuleState) => void }) {
  const [tab, setTab] = useState<'presets' | 'custom'>(() => (activePreset(state) ? 'presets' : 'custom'))
  return (
    <Tabs value={tab} onValueChange={value => setTab(value as 'presets' | 'custom')}>
      <TabsList aria-label="How to set the condition">
        <TabsTrigger value="presets">Presets</TabsTrigger>
        <TabsTrigger value="custom">Custom</TabsTrigger>
      </TabsList>
      <TabsContent value="presets" className="pt-4 text-foreground">
        <PresetsTab state={state} onChange={onChange} />
      </TabsContent>
      <TabsContent value="custom" className="pt-4 text-foreground">
        <CustomBuilder state={state} onChange={onChange} />
      </TabsContent>
    </Tabs>
  )
}

function CustomBuilder({ state, onChange }: { state: RuleState; onChange: (state: RuleState) => void }) {
  const set = (changes: Partial<RuleState>) => onChange({ ...state, ...changes })
  const several = state.conditions.length > 1
  const unit = state.byMinutes ? ' minutes' : ' readings'

  return (
    <div className="space-y-4">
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

      <div className="space-y-4">
        <SegmentedField
          label="Hold for"
          value={state.byMinutes ? 'minutes' : 'readings'}
          onValueChange={value => set({ byMinutes: value === 'minutes' })}
          options={[{ value: 'readings', label: 'Readings in a row' }, { value: 'minutes', label: 'Minutes' }]}
        />
        {state.byMinutes ? (
          <ValueSlider label="Held for" suffix=" minutes" scale={{ min: 1, max: 120, step: 1 }} min={1} max={10080} value={state.minutes} onValueChange={value => set({ minutes: value })} decimals={0} />
        ) : (
          <ValueSlider label="Readings in a row" scale={{ min: 1, max: 20, step: 1 }} min={1} max={100} value={state.readings} onValueChange={value => set({ readings: value })} decimals={0} />
        )}
        <ValueSlider label="Clear after" hint="Left at 0, it clears once it has been fine for as long as it took to fire." suffix={unit} min={0} max={10080} value={state.clearAfter} onValueChange={value => set({ clearAfter: value })} decimals={0} />
      </div>
    </div>
  )
}
