import { TIME_RANGE_CONFIG, type TimeRange } from '@/types/probe'

/**
 * How far back the charts can go. That is set where ClearPing runs
 * (src/lib/db/retention.ts), which the browser cannot read, so the root layout
 * hands it over on <html data-history-days>, as it does the time zone.
 */

const RANGES = Object.keys(TIME_RANGE_CONFIG) as TimeRange[]

/** The ranges that were always there, whatever is kept. */
const ALWAYS = '90d'

/** The most of a period its lost packets are looked into for: every reading of it is read. */
export const LOSS_ANALYSIS_DAYS = 90

/**
 * The ranges worth offering when history goes back `days`, or for good: every
 * one up to 90 days, and then each that shows more than the one before it.
 */
export function rangesFor(days: number | null): TimeRange[] {
  return RANGES.filter((range, at) =>
    at <= RANGES.indexOf(ALWAYS) || days === null || days * 24 > TIME_RANGE_CONFIG[RANGES[at - 1]].hours
  )
}

/** What the layout writes for the page: a number of days, or `all`. */
export const historyAttribute = (days: number | null): string => (days === null ? 'all' : String(days))

/** Days of history there can be, as this page was told, or null for good. */
export function shownHistoryDays(): number | null {
  const given = document.documentElement.dataset.historyDays
  return given === 'all' ? null : Number(given) || LOSS_ANALYSIS_DAYS
}
