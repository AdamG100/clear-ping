import type { AlertMetric } from './probe';
import type { ProbeId } from './probe-agent';

/**
 * What an alert watches for, beyond one threshold: several conditions, how long
 * they must hold, how it clears, where it applies, and how many probes must
 * agree. An alert made before these existed is one condition, held for some
 * readings in a row, on every probe of the monitors ticked for it.
 */

/** Above, at or above, below, at or below, equal to, and not equal to. */
export type AlertOperator = 'gt' | 'gte' | 'lt' | 'lte' | 'eq' | 'neq';

export const ALERT_OPERATORS: readonly AlertOperator[] = ['gt', 'gte', 'lt', 'lte', 'eq', 'neq'];

/** One thing an alert watches: a metric past a threshold. */
export interface AlertCondition {
  metric: AlertMetric;
  /**
   * How the reading is compared with the threshold. Absent is the side of it
   * the metric has always been a problem on (above, or below for the days a
   * certificate or domain has left), so an alert saved before operators
   * existed means what it did.
   */
  operator?: AlertOperator;
  /** The value that is a problem (ignored for `unreachable`). */
  threshold: number;
  /** Where the problem is over, when that is not the threshold itself: a rule that fires above 5% and clears below 2%. */
  clearThreshold?: number;
  /** Judge the mean of the newest this-many readings instead of the newest alone. */
  window?: number;
}

/** How several conditions add up: any one, all of them, or at least this many. */
export type AlertCombine = 'any' | 'all' | { atLeast: number };

/** How many of a monitor's probes must be in breach for it to be. */
export type ProbePolicy =
  | { kind: 'any' }
  | { kind: 'all' }
  | { kind: 'atLeast'; count: number }
  /** `of: 'healthy'` takes the share of the probes that are reporting, not of all the monitor's probes. */
  | { kind: 'share'; percent: number; of?: 'healthy' };

/**
 * How spread out the probes in breach must be: from at least this many
 * different regions and networks (the labels set under Settings, Probes). A
 * probe with no label there counts for neither.
 */
export interface ProbeSpread {
  regions?: number;
  networks?: number;
}

/** Somewhere an alert applies: a monitor, everything in a group, or what one probe measures. */
export type AlertScopeEntry = { kind: 'monitor' | 'group' | 'probe'; ref: string };

/** What an alert says beyond one metric and threshold. All optional: left out, the alert is as it was. */
export interface AlertRuleSettings {
  /** Its conditions, one to six. Absent is the one in `metric` and `threshold`. */
  conditions?: AlertCondition[];
  combine?: AlertCombine;
  /** Hold for this many minutes rather than `consecutiveProbes` readings. */
  forMinutes?: number;
  /** How long it must be clear to resolve, in the unit of the duration; the duration itself when absent. */
  clearAfter?: number;
  policy?: ProbePolicy;
  /** The probes in breach must also span this many regions and networks; no such rule when absent. */
  spread?: ProbeSpread | null;
  /** Only these probes count; every probe of each monitor when absent. */
  probes?: ProbeId[] | null;
  /** Everywhere it applies besides the monitors ticked. */
  scope?: AlertScopeEntry[];
  /** How serious it is. Shown on the list and in messages; Critical when absent. */
  severity?: AlertSeverity;
  /** When nothing is sent; it still shows as firing. */
  quietHours?: QuietHours | null;
  /**
   * What happens when it fires, in the order the form lists it. Absent is what
   * an alert has always done: notify its URLs, and trace if it is set to.
   */
  actions?: AlertAction[];
}

export type AlertSeverity = 'info' | 'warning' | 'critical';

export const ALERT_SEVERITIES: readonly AlertSeverity[] = ['info', 'warning', 'critical'];

/**
 * A stretch of the day, in the time zone ClearPing shows times in, when no
 * notification is sent. `from` and `to` are "HH:MM"; `to` before `from` runs
 * past midnight. `days` are the days it starts on (0 is Sunday); every day when absent.
 */
export interface QuietHours {
  from: string;
  to: string;
  days?: number[];
  /** Still send the URLs of an escalation, which is for what has gone unanswered. */
  allowEscalation?: boolean;
}

/** What an alert does when it fires: one of these, as a card in the form. */
export type AlertAction =
  | {
      type: 'notify';
      urls: string[];
      /** Also send when it clears. True when absent. */
      onClear?: boolean;
      /** While it is still firing, send again every this many minutes. Never when absent. */
      repeatMinutes?: number;
    }
  | { type: 'escalate'; afterMinutes: number; urls: string[] }
  | { type: 'trace'; cooldownMinutes: number; keepCount: number; keepDays: number }
  /** What a notification says, with {monitor}, {group}, {condition}, {value}, {probes}, {since} and {state} filled in. */
  | { type: 'message'; title?: string; body?: string };

/** One condition as it stood when an alert fired or cleared. */
export interface ConditionResult {
  label: string;
  /** The value, worded, or null when the probe had none. */
  observed: string | null;
  /** Whether it held at that moment. */
  held: boolean;
}

/** One probe as it stood when an alert fired or cleared. */
export interface ProbeVerdict {
  probe: ProbeId;
  name: string;
  breaching: boolean;
  /** Not reporting: no reading in two intervals, or its probe agent is down. */
  silent: boolean;
  /** Where it is, as labelled under Settings, Probes. */
  region?: string;
  network?: string;
}

/** An entry in an alert's history: what changed, and why. */
export interface AlertHistoryEvent {
  id: number;
  at: number;
  alertId: string;
  targetId: string;
  targetName: string;
  transition: 'firing' | 'resolved';
  conditions: ConditionResult[];
  probes: ProbeVerdict[];
  /** The policy and what it came to: "at least 4 of 7 probes: 5 in breach". */
  reason: string;
}
