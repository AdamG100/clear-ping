/**
 * Where the marks go along a chart's time axis, and what each one says.
 *
 * A mark is only useful on a time someone would say out loud: on the hour, on
 * the quarter, at midnight. So the gap between marks is picked from the gaps a
 * clock is read in, the smallest of them that leaves the labels room to be
 * read, and the marks are put on round times by the clock of the zone times
 * are shown in (see time-zone.ts) rather than at even fractions of whatever
 * period happens to be on screen.
 */

import { displayTimeZone, wallClock, zonedTime, zoneOffset } from '../time-zone'

const SECOND = 1000
const MINUTE = 60 * SECOND
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR

/** Smallest first. Every one under a day divides a day, so midnight is always a mark. */
const STEPS = [
  5 * SECOND, 10 * SECOND, 15 * SECOND, 30 * SECOND,
  MINUTE, 2 * MINUTE, 5 * MINUTE, 10 * MINUTE, 15 * MINUTE, 30 * MINUTE,
  HOUR, 2 * HOUR, 3 * HOUR, 6 * HOUR, 12 * HOUR,
  DAY, 2 * DAY, 3 * DAY, 7 * DAY, 14 * DAY, 28 * DAY,
]

/** For more than fits those: a year is read by its months. Every one divides a year, so January is always a mark. */
const MONTH_STEPS = [1, 2, 3, 6, 12]
const MONTH = 30.4 * DAY

/** The width of one character of an axis label, which is set in 10px mono. */
const CHARACTER_PX = 6
/** Clear space between one label and the next. */
const LABEL_GAP_PX = 12

export interface TimeTick {
  /** Epoch milliseconds. */
  time: number
  label: string
}

/** How many characters a label takes when the marks are `step` apart. */
function labelLength(step: number): number {
  if (step >= DAY) return 'Oct 13'.length
  return step < MINUTE ? '02:30:15 PM'.length : '02:30 PM'.length
}

/**
 * The formatters labels are written with, made once each: making one is the
 * slow part of formatting a date, and an axis writes dozens of labels.
 */
const labelFormatters = new Map<string, Intl.DateTimeFormat>()

function labelFormatter(kind: 'month' | 'date' | 'minutes' | 'seconds', zone: string | undefined): Intl.DateTimeFormat {
  const key = `${kind} ${zone ?? ''}`
  let formatter = labelFormatters.get(key)
  if (!formatter) {
    formatter = new Intl.DateTimeFormat(
      'en-US',
      kind === 'month'
        ? { month: 'short', year: 'numeric', timeZone: zone }
        : kind === 'date'
        ? { month: 'short', day: 'numeric', timeZone: zone }
        : { hour: '2-digit', minute: '2-digit', second: kind === 'seconds' ? '2-digit' : undefined, hourCycle: 'h23', timeZone: zone }
    )
    labelFormatters.set(key, formatter)
  }
  return formatter
}

function labelFor(time: number, step: number, zone: string | undefined): string {
  const date = new Date(time)

  // Midnight is where the date changes, which is worth more than "00:00".
  const clock = wallClock(time, zone)
  const midnight = clock.hour === 0 && clock.minute === 0 && clock.second === 0
  if (step >= DAY || midnight) return labelFormatter('date', zone).format(date)

  return labelFormatter(step < MINUTE ? 'seconds' : 'minutes', zone).format(date)
}

/** Every time from `start` to `end` that is a whole number of `step`s past midnight in `zone`. */
function roundTimes(start: number, end: number, step: number, zone: string | undefined): number[] {
  const times: number[] = []

  if (step < HOUR) {
    // Clocks are only ever moved by a multiple of these steps, so counting
    // from the offset in force at the start stays on round minutes throughout.
    const offset = zoneOffset(start, zone)
    for (let time = Math.ceil((start + offset) / step) * step - offset; time <= end; time += step) times.push(time)
    return times
  }

  // By the calendar from here up, a day at a time: a day is 23 or 25 hours
  // long twice a year, and marks counted out in milliseconds would slide off
  // the hour for the rest of the chart.
  const first = wallClock(start, zone)
  for (let days = 0; ; days++) {
    const midnight = zonedTime(first.year, first.month, first.day + days, 0, 0, zone)
    if (midnight > end) break

    if (step >= DAY) {
      // Counted from a fixed day, so the marks stay on the same dates as the
      // period on screen moves forward. That day is a Monday (the 1st of
      // January 1970 was a Thursday), so marks a week apart are on Mondays.
      const dayNumber = Math.round(Date.UTC(first.year, first.month - 1, first.day + days) / DAY) + 3
      if (dayNumber % (step / DAY) === 0) times.push(midnight)
      continue
    }
    for (let hour = 0; hour < 24; hour += step / HOUR) {
      const time = zonedTime(first.year, first.month, first.day + days, hour, 0, zone)
      // An hour the clocks skipped comes back as the one after it.
      if (time !== times[times.length - 1]) times.push(time)
    }
  }
  return times.filter(time => time >= start && time <= end)
}

/** The first of every month from `start` to `end` that is a whole number of `step` months into its year. */
function monthTimes(start: number, end: number, step: number, zone: string | undefined): number[] {
  const first = wallClock(start, zone)
  const times: number[] = []
  for (let month = Math.floor((first.month - 1) / step) * step + 1; ; month += step) {
    const time = zonedTime(first.year, month, 1, 0, 0, zone)
    if (time > end) return times
    if (time >= start) times.push(time)
  }
}

/**
 * The marks for a period drawn `plotWidth` pixels wide: as many as fit with
 * their labels clear of each other. On the clock of `zone`: the zone times
 * are shown in unless another is named, or the viewer's own if neither is.
 */
export function timeTicks(start: number, end: number, plotWidth: number, zone = displayTimeZone()): TimeTick[] {
  const span = end - start
  if (!Number.isFinite(span) || span <= 0 || plotWidth <= 0) return []

  const fits = (step: number) => (span / step) * (labelLength(step) * CHARACTER_PX + LABEL_GAP_PX) <= plotWidth
  const step = STEPS.find(fits)
  if (step === undefined) {
    const labelPx = 'Oct 2026'.length * CHARACTER_PX + LABEL_GAP_PX
    const months = MONTH_STEPS.find(each => (span / (each * MONTH)) * labelPx <= plotWidth) ?? 12
    return monthTimes(start, end, months, zone).map(time => ({ time, label: labelFormatter('month', zone).format(time) }))
  }

  return roundTimes(start, end, step, zone).map(time => ({ time, label: labelFor(time, step, zone) }))
}
