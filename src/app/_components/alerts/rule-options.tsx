'use client'

import { Checkbox } from '@/components/arc/checkbox/checkbox'
import { NumberField } from '@/components/arc/number-field/number-field'
import { Select } from '@/components/arc/select/select'
import { groupLabel } from '@/lib/targets/group-path'
import { describePolicy, describeSpread } from '@/lib/alerts/rules'
import type { AlertScopeEntry, ProbePolicy, ProbeSpread } from '@/types/alert-rules'
import type { ProbeId, ProbeSummary } from '@/types/probe-agent'
import { ProbeChecklist } from '../targets/probe-checklist'

/** Which probes must agree, and where else the alert applies: what "Which probes must agree" holds, as the form keeps it. */
export interface RuleOptions {
  /** `shareHealthy` is a share of the probes that are reporting. */
  policy: ProbePolicy['kind'] | 'shareHealthy'
  policyCount: number
  policyPercent: number
  /** The probes in breach must come from this many regions and networks; 0 for no rule. */
  spreadRegions: number
  spreadNetworks: number
  /** The probes that count; null for every probe. */
  probes: ProbeId[] | null
  groups: string[]
  probeScope: ProbeId[]
  /** Also tell the alert's notification URLs when a probe agent goes offline or is back. */
  probeAgentOffline: boolean
}

export const NO_OPTIONS: RuleOptions = {
  policy: 'any', policyCount: 2, policyPercent: 60, spreadRegions: 0, spreadNetworks: 0, probes: null, groups: [], probeScope: [], probeAgentOffline: false,
}

/** The options an existing alert has, as the form keeps them. */
export function optionsOf(alert: {
  policy?: ProbePolicy; spread?: ProbeSpread | null; probes?: ProbeId[] | null; scope?: AlertScopeEntry[]; probeAgentOffline?: boolean
}): RuleOptions {
  const policy = alert.policy ?? { kind: 'any' }
  return {
    policy: policy.kind === 'share' && policy.of === 'healthy' ? 'shareHealthy' : policy.kind,
    spreadRegions: alert.spread?.regions ?? 0,
    spreadNetworks: alert.spread?.networks ?? 0,
    policyCount: policy.kind === 'atLeast' ? policy.count : 2,
    policyPercent: policy.kind === 'share' ? policy.percent : 60,
    probes: alert.probes ?? null,
    groups: (alert.scope ?? []).filter(entry => entry.kind === 'group').map(entry => entry.ref),
    probeScope: (alert.scope ?? []).filter(entry => entry.kind === 'probe').map(entry => entry.ref),
    probeAgentOffline: alert.probeAgentOffline === true,
  }
}

export function policyOfOptions(options: RuleOptions): ProbePolicy {
  return options.policy === 'atLeast' ? { kind: 'atLeast', count: options.policyCount }
    : options.policy === 'share' ? { kind: 'share', percent: options.policyPercent }
    : options.policy === 'shareHealthy' ? { kind: 'share', percent: options.policyPercent, of: 'healthy' }
    : { kind: options.policy }
}

export function spreadOfOptions(options: RuleOptions): ProbeSpread | null {
  return options.spreadRegions > 0 || options.spreadNetworks > 0
    ? { ...(options.spreadRegions > 0 ? { regions: options.spreadRegions } : {}), ...(options.spreadNetworks > 0 ? { networks: options.spreadNetworks } : {}) }
    : null
}

/** What the options add to an alert's payload. */
export function ruleFields(options: RuleOptions): {
  policy: ProbePolicy; spread: ProbeSpread | null; probes: ProbeId[] | null; scope: AlertScopeEntry[]; probeAgentOffline: boolean
} {
  return {
    policy: policyOfOptions(options),
    spread: spreadOfOptions(options),
    probes: options.probes,
    probeAgentOffline: options.probeAgentOffline,
    scope: [
      ...options.groups.map(ref => ({ kind: 'group' as const, ref })),
      ...options.probeScope.map(ref => ({ kind: 'probe' as const, ref })),
    ],
  }
}

function toggle<T>(list: T[], item: T, on: boolean): T[] {
  return on ? [...list.filter(each => each !== item), item] : list.filter(each => each !== item)
}

/** How many probes must agree, and which count. Only where there is more than one probe. */
export function ProbesAgree({ options, onChange, probes }: { options: RuleOptions; onChange: (options: RuleOptions) => void; probes: ProbeSummary[] }) {
  const set = (changes: Partial<RuleOptions>) => onChange({ ...options, ...changes })
  const spread = describeSpread(spreadOfOptions(options))
  return (
    <div className="space-y-4 text-foreground">
      <Select
        label="Fire when"
        value={options.policy}
        onValueChange={value => set({ policy: value as RuleOptions['policy'] })}
        options={[
          { value: 'any', label: 'Any one probe sees it' },
          { value: 'all', label: 'Every probe sees it' },
          { value: 'atLeast', label: 'At least some number of probes' },
          { value: 'share', label: 'At least a share of the probes' },
          { value: 'shareHealthy', label: 'At least a share of the probes that are reporting' },
        ]}
      />
      {options.policy === 'atLeast' && <NumberField label="At least this many probes" min={1} max={1000} value={options.policyCount} onValueChange={value => set({ policyCount: value })} />}
      {(options.policy === 'share' || options.policy === 'shareHealthy') && <NumberField label="At least this share of them" suffix="%" min={1} max={100} value={options.policyPercent} onValueChange={value => set({ policyPercent: value })} />}
      <div className="grid items-start gap-4 sm:grid-cols-2">
        <NumberField label="From at least this many regions (0 for any)" min={0} max={20} value={options.spreadRegions} onValueChange={value => set({ spreadRegions: value })} />
        <NumberField label="From at least this many networks (0 for any)" min={0} max={20} value={options.spreadNetworks} onValueChange={value => set({ spreadNetworks: value })} />
      </div>
      <p className="text-xs text-muted-foreground">
        {describePolicy(policyOfOptions(options), probes.length)} must see it{spread ? `, ${spread}` : ''}. A probe whose probe agent is offline does not count as seeing it.
      </p>
      <fieldset className="space-y-2">
        <legend className="text-sm font-medium">Count these probes</legend>
        <ProbeChecklist idPrefix="alert-probes" probes={probes} value={options.probes ?? probes.map(probe => probe.id)} onChange={next => set({ probes: next.length === probes.length ? null : next })} />
      </fieldset>
    </div>
  )
}

/** Besides the monitors ticked: whole groups, and everything one probe measures. */
export function WhereElse({ options, onChange, groups, probes }: { options: RuleOptions; onChange: (options: RuleOptions) => void; groups: string[]; probes: ProbeSummary[] }) {
  const set = (changes: Partial<RuleOptions>) => onChange({ ...options, ...changes })
  const several = probes.length > 1
  return (
    <div className="space-y-4 text-foreground">
      <p className="text-xs text-muted-foreground">Besides the monitors ticked, including any added to these later.</p>
      {groups.length > 0 && (
        <fieldset className="space-y-2">
          <legend className="text-sm font-medium">Groups</legend>
          {groups.map(group => (
            <Checkbox key={group} label={groupLabel(group)} checked={options.groups.includes(group)} onCheckedChange={on => set({ groups: toggle(options.groups, group, on === true) })} />
          ))}
        </fieldset>
      )}
      {several && (
        <fieldset className="space-y-2">
          <legend className="text-sm font-medium">Everything one probe measures</legend>
          {probes.map(probe => (
            <Checkbox key={probe.id} label={probe.name} checked={options.probeScope.includes(probe.id)} onCheckedChange={on => set({ probeScope: toggle(options.probeScope, probe.id, on === true) })} />
          ))}
        </fieldset>
      )}
      {several && (
        <Checkbox
          label="Also tell the notification URLs when a probe agent goes offline"
          description="And when it is back. How long one may be silent is set under Settings, Probes."
          checked={options.probeAgentOffline}
          onCheckedChange={on => set({ probeAgentOffline: on === true })}
        />
      )}
      {groups.length === 0 && !several && <p className="text-xs text-muted-foreground">There are no groups or probe agents to add yet.</p>}
    </div>
  )
}
