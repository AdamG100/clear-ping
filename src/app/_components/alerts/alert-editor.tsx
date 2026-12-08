'use client'

import { useMemo, useState } from 'react'
import { Alert as Notice } from '@/components/arc/alert/alert'
import { Accordion } from '@/components/arc/accordion/accordion'
import { Button } from '@/components/arc/button/button'
import { Input } from '@/components/arc/input/input'
import { alertTitle, describeCondition } from '@/lib/alerts/delivery'
import { allUrlsOf } from '@/lib/alerts/actions'
import { describeAlertSentence } from '@/lib/alerts/sentence'
import type { AlertAction, AlertSeverity } from '@/types/alert-rules'
import type { ProbeSummary } from '@/types/probe-agent'
import { TRACEABLE_ALERT_METRICS, tracesByDefault, type AlertMetric, type GroupOrder, type Target } from '@/types/probe'
import type { AlertResponse } from './alerts-view'
import { ActionList, actionsOfDrafts, draftsOf, newDraft, type ActionDraft } from './action-list'
import { ConditionBuilder, ruleStateFields, ruleStateOf } from './condition-builder'
import type { RuleState } from '@/lib/alerts/presets'
import { FormSection } from './form-section'
import { MonitorPicker } from './monitor-picker'
import { NO_OPTIONS, optionsOf, ProbesAgree, ruleFields, WhereElse, type RuleOptions } from './rule-options'
import { NO_QUIET, QuietHoursField, quietDraftOf, quietOfDraft, quietProblem, SeverityField } from './settings-extras'

/** What the editor hands back to be saved. */
export interface AlertPayload {
  name: string
  metric: AlertMetric
  threshold: number
  consecutiveProbes: number
  notifyUrls: string[]
  targetIds: string[]
  conditions: unknown
  combine: unknown
  forMinutes: number | null
  clearAfter: number | null
  policy: unknown
  spread: unknown
  probes: string[] | null
  scope: unknown
  probeAgentOffline: boolean
  severity: AlertSeverity
  quietHours: unknown
  actions: AlertAction[]
}

const BLANK_RULE: RuleState = { conditions: [{ metric: 'unreachable', threshold: 0 }], combine: 'any', combineCount: 2, byMinutes: false, minutes: 5, readings: 3, clearAfter: 0 }

/**
 * The form for a new alert or an existing one: the questions on the left in
 * numbered sections, and on the right the alert read back as a sentence with
 * Save and Cancel. Narrow, the summary stacks above and Save sticks to the
 * bottom of the screen.
 */
export function AlertEditor({
  alert,
  targets,
  groupOrders,
  groups,
  probes,
  saving,
  onSubmit,
  onCancel,
  onPurgeTraces,
}: {
  alert: AlertResponse | null
  targets: Target[]
  groupOrders: GroupOrder[]
  groups: string[]
  probes: ProbeSummary[]
  saving: boolean
  onSubmit: (payload: AlertPayload) => void
  onCancel: () => void
  onPurgeTraces?: () => Promise<void>
}) {
  const [name, setName] = useState(alert?.name ?? '')
  const [rule, setRule] = useState<RuleState>(() => (alert ? ruleStateOf(alert) : BLANK_RULE))
  const [drafts, setDrafts] = useState<ActionDraft[]>(() => (alert ? draftsOf(alert) : [newDraft('notify'), newDraft('trace')]))
  // A new alert traces or not by what it watches, until someone adds or removes the trace action.
  const [traceChosen, setTraceChosen] = useState(alert !== null)
  const [severity, setSeverity] = useState<AlertSeverity>(alert?.severity ?? 'critical')
  const [quiet, setQuiet] = useState(() => quietDraftOf(alert?.quietHours))
  const [selected, setSelected] = useState(() => new Set(alert?.targets.map(entry => entry.targetId) ?? []))
  const [options, setOptions] = useState<RuleOptions>(() => (alert ? optionsOf(alert) : NO_OPTIONS))
  const [attempted, setAttempted] = useState(false)

  const traceable = rule.conditions.some(condition => TRACEABLE_ALERT_METRICS.includes(condition.metric))
  const changeRule = (next: RuleState) => {
    setRule(next)
    if (traceChosen) return
    const wants = tracesByDefault(next.conditions[0].metric)
    setDrafts(current => {
      const has = current.some(draft => draft.type === 'trace')
      if (wants === has) return current
      return wants ? [...current, newDraft('trace')] : current.filter(draft => draft.type !== 'trace')
    })
  }
  const changeDrafts = (next: ActionDraft[]) => {
    if (next.some(draft => draft.type === 'trace') !== drafts.some(draft => draft.type === 'trace')) setTraceChosen(true)
    setDrafts(next)
  }

  const built = actionsOfDrafts(drafts, traceable)
  // An empty notify action is a placeholder, not something to keep.
  const actions = built.actions.filter(action => !(action.type === 'notify' && action.urls.length === 0 && !action.repeatMinutes))
  const fields = ruleStateFields(rule)
  const sendsAnywhere = allUrlsOf(actions.filter(action => action.type === 'notify')).length > 0
  const covered = options.groups.length + options.probeScope.length

  const problems = [
    rule.conditions.some(each => !Number.isFinite(each.threshold) || each.threshold < 0) && 'A value must be a number, zero or more.',
    !rule.byMinutes && (!Number.isInteger(rule.readings) || rule.readings < 1 || rule.readings > 100) && 'The number of readings in a row must be between 1 and 100.',
    rule.byMinutes && (!Number.isInteger(rule.minutes) || rule.minutes < 1) && 'Hold for a whole number of minutes, one or more.',
    built.problem,
    quietProblem(quiet),
    selected.size === 0 && covered === 0 && 'Tick at least one monitor, group or probe for the alert to watch.',
  ].filter((problem): problem is string => !!problem)

  const handleSubmit = () => {
    if (problems.length > 0) {
      setAttempted(true)
      return
    }
    const rest = ruleFields(options)
    onSubmit({
      name: name.trim(),
      ...fields,
      ...rest,
      notifyUrls: allUrlsOf(actions.filter(action => action.type === 'notify')),
      targetIds: [...selected],
      severity,
      quietHours: quietOfDraft(quiet),
      actions,
    })
  }

  const sentence = useMemo(
    () =>
      describeAlertSentence(
        {
          metric: fields.metric,
          threshold: fields.threshold,
          conditions: fields.conditions,
          combine: rule.combine === 'atLeast' ? { atLeast: rule.combineCount } : rule.combine,
          forMinutes: fields.forMinutes ?? undefined,
          consecutiveProbes: fields.consecutiveProbes,
          policy: ruleFields(options).policy,
          spread: ruleFields(options).spread,
          actions,
          quietHours: quietOfDraft(quiet),
        },
        { monitors: selected.size, alsoCovers: covered, probeCount: probes.length, notifyUrls: allUrlsOf(actions.filter(action => action.type === 'notify')) }
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [rule, options, selected.size, covered, probes.length, drafts, quiet, traceable]
  )

  const placeholder = describeCondition(rule.conditions[0])
  const summary = (
    <div className="space-y-4">
      <div>
        <p className="text-sm font-medium text-foreground">{name.trim() || alertTitle({ metric: fields.metric, threshold: fields.threshold, name: '' })}</p>
        <p className="mt-2 text-sm leading-relaxed text-muted-foreground" aria-live="polite">{sentence}</p>
      </div>
      {!sendsAnywhere && (
        <Notice tone="warning" title="Nothing will be sent">
          This alert will only be shown on the dashboard. Paste a notification URL into Notify to have it sent.
        </Notice>
      )}
      {attempted && problems.length > 0 && <Notice tone="danger" title="Not saved yet">{problems[0]}</Notice>}
      <div className="flex gap-2">
        <Button type="button" variant="secondary" className="flex-1" onClick={onCancel}>Cancel</Button>
        <Button type="submit" className="flex-1" loading={saving} aria-disabled={problems.length > 0}>{alert ? 'Save changes' : 'Create alert'}</Button>
      </div>
    </div>
  )

  return (
    <form className="grid items-start gap-4 @4xl/main:grid-cols-[minmax(0,1fr)_22rem] @4xl/main:gap-6" noValidate onSubmit={event => { event.preventDefault(); handleSubmit() }}>
      <div className="min-w-0 space-y-4">
        <FormSection number={1} tone="series-1" title="Condition" hint="Pick a common alert and adjust it, or build your own.">
          <ConditionBuilder state={rule} onChange={changeRule} />
        </FormSection>

        <FormSection number={2} tone="series-2" title="Monitors" hint="Each monitor fires and clears on its own.">
          {targets.length === 0 ? (
            <p className="text-sm text-muted-foreground">There are no monitors yet. Add one from the Monitors page first.</p>
          ) : (
            <MonitorPicker targets={targets} groupOrders={groupOrders} selected={selected} onChange={setSelected} />
          )}
        </FormSection>

        <FormSection number={3} tone="series-4" title="When it fires" hint="What happens, in order. Add as many as you like.">
          <ActionList testContext={{ alertId: alert?.id, metric: fields.metric, threshold: fields.threshold }} drafts={drafts} onChange={changeDrafts} traceable={traceable} onPurgeTraces={onPurgeTraces} saving={saving} />
          <div className="grid items-start gap-6 border-t border-border pt-4 @2xl/main:grid-cols-2">
            <SeverityField value={severity} onChange={setSeverity} />
            <QuietHoursField draft={quiet} onChange={setQuiet} />
          </div>
        </FormSection>

        <FormSection title="More options">
          <Input id="alert-name" label="Name (optional)" placeholder={placeholder} value={name} onChange={event => setName(event.target.value)} maxLength={80} />
          <Accordion
            defaultOpen={-1}
            items={[
              ...(probes.length > 1 ? [{ title: 'Which probes must agree', content: <ProbesAgree options={options} onChange={setOptions} probes={probes} /> }] : []),
              { title: 'Where else it applies', content: <WhereElse options={options} onChange={setOptions} groups={groups} probes={probes} /> },
            ]}
          />
        </FormSection>
      </div>

      <aside className="space-y-4 @4xl/main:sticky @4xl/main:top-6 @4xl/main:order-last">
        <div className="hidden rounded-3xl border border-border bg-card p-4 text-card-foreground @4xl/main:block">{summary}</div>
      </aside>

      {/* Narrow: the summary and Save stay at the foot of the screen. */}
      <div className="sticky bottom-0 z-20 -mx-4 border-t border-border bg-card/95 p-4 backdrop-blur-none @4xl/main:hidden">{summary}</div>
    </form>
  )
}
