import { describe, expect, it } from 'vitest'
import { describeQuietHours, inQuietHours, minutesOf, parseQuietHours } from './quiet'

// 2026-08-14 is a Friday.
const at = (iso: string) => Date.parse(iso)

describe('quiet hours in one day', () => {
  const day = { from: '09:00', to: '17:00' }

  it('is quiet from the start up to but not including the end', () => {
    expect(inQuietHours(day, at('2026-08-14T08:59:00Z'), 'UTC')).toBe(false)
    expect(inQuietHours(day, at('2026-08-14T09:00:00Z'), 'UTC')).toBe(true)
    expect(inQuietHours(day, at('2026-08-14T16:59:00Z'), 'UTC')).toBe(true)
    expect(inQuietHours(day, at('2026-08-14T17:00:00Z'), 'UTC')).toBe(false)
  })

  it('is never quiet with none set', () => {
    expect(inQuietHours(null, at('2026-08-14T12:00:00Z'), 'UTC')).toBe(false)
    expect(inQuietHours(undefined, at('2026-08-14T12:00:00Z'), 'UTC')).toBe(false)
  })
})

describe('quiet hours across midnight', () => {
  const night = { from: '22:00', to: '07:00' }

  it('covers the evening and the morning after it', () => {
    expect(inQuietHours(night, at('2026-08-14T21:59:00Z'), 'UTC')).toBe(false)
    expect(inQuietHours(night, at('2026-08-14T22:00:00Z'), 'UTC')).toBe(true)
    expect(inQuietHours(night, at('2026-08-14T23:59:00Z'), 'UTC')).toBe(true)
    expect(inQuietHours(night, at('2026-08-15T00:00:00Z'), 'UTC')).toBe(true)
    expect(inQuietHours(night, at('2026-08-15T06:59:00Z'), 'UTC')).toBe(true)
    expect(inQuietHours(night, at('2026-08-15T07:00:00Z'), 'UTC')).toBe(false)
  })

  it('belongs to the day it started on: Friday night is quiet on Saturday morning', () => {
    const fridayNights = { ...night, days: [5] }
    expect(inQuietHours(fridayNights, at('2026-08-14T23:00:00Z'), 'UTC')).toBe(true)
    // Saturday 03:00 is the end of Friday's window, though Saturday is not ticked.
    expect(inQuietHours(fridayNights, at('2026-08-15T03:00:00Z'), 'UTC')).toBe(true)
    // Saturday evening starts Saturday's window, which is not ticked.
    expect(inQuietHours(fridayNights, at('2026-08-15T23:00:00Z'), 'UTC')).toBe(false)
    // Friday at 03:00 is the end of Thursday's window.
    expect(inQuietHours(fridayNights, at('2026-08-14T03:00:00Z'), 'UTC')).toBe(false)
  })
})

describe('quiet hours in a time zone', () => {
  const night = { from: '22:00', to: '07:00' }

  it('reads the clock where it is set, not in UTC', () => {
    // 23:30 in New York (UTC-4 in August) is 03:30 UTC the next day.
    expect(inQuietHours(night, at('2026-08-15T03:30:00Z'), 'America/New_York')).toBe(true)
    // 14:00 UTC is 10:00 in New York: awake.
    expect(inQuietHours(night, at('2026-08-14T14:00:00Z'), 'America/New_York')).toBe(false)
    // 21:30 UTC is 07:30 the next morning in Sydney (UTC+10): awake. 12:30 UTC is 22:30 there: quiet.
    expect(inQuietHours(night, at('2026-08-14T21:30:00Z'), 'Australia/Sydney')).toBe(false)
    expect(inQuietHours(night, at('2026-08-14T12:30:00Z'), 'Australia/Sydney')).toBe(true)
  })

  it('takes the day from the zone too', () => {
    // 2026-08-15T02:00Z is still Friday evening (22:00) in New York, so a Friday window has begun.
    expect(inQuietHours({ ...night, days: [5] }, at('2026-08-15T02:00:00Z'), 'America/New_York')).toBe(true)
    // In UTC it is already Saturday 02:00, the end of Friday's window: also quiet; but Saturday-only is not.
    expect(inQuietHours({ ...night, days: [6] }, at('2026-08-15T02:00:00Z'), 'America/New_York')).toBe(false)
  })

  it('follows a clock change', () => {
    // London goes back on 2026-10-25: 22:30 UTC is 22:30 GMT, but 21:30 UTC the day before was 22:30 BST.
    expect(inQuietHours(night, at('2026-10-24T21:30:00Z'), 'Europe/London')).toBe(true)
    expect(inQuietHours(night, at('2026-10-25T21:30:00Z'), 'Europe/London')).toBe(false)
  })
})

describe('checking quiet hours', () => {
  it('reads a time as minutes', () => {
    expect(minutesOf('07:30')).toBe(450)
    expect(minutesOf('24:00')).toBeNull()
    expect(minutesOf('7:30')).toBeNull()
  })

  it('tidies what is valid and says what is not', () => {
    expect(parseQuietHours(null)).toEqual({ ok: true, quiet: null })
    expect(parseQuietHours({ from: '22:00', to: '07:00', days: [5, 1, 5], allowEscalation: true })).toEqual({
      ok: true,
      quiet: { from: '22:00', to: '07:00', days: [1, 5], allowEscalation: true },
    })
    // Every day is the same as none ticked.
    expect(parseQuietHours({ from: '22:00', to: '07:00', days: [0, 1, 2, 3, 4, 5, 6] })).toEqual({ ok: true, quiet: { from: '22:00', to: '07:00' } })
    expect(parseQuietHours({ from: '22:00', to: '22:00' })).toMatchObject({ ok: false })
    expect(parseQuietHours({ from: '25:00', to: '07:00' })).toMatchObject({ ok: false })
    expect(parseQuietHours({ from: '22:00', to: '07:00', days: [7] })).toMatchObject({ ok: false })
    expect(parseQuietHours('nightly')).toMatchObject({ ok: false })
  })

  it('says them in words', () => {
    expect(describeQuietHours({ from: '22:00', to: '07:00' })).toBe('22:00 to 07:00 every day')
    expect(describeQuietHours({ from: '09:00', to: '17:00', days: [6, 0] })).toBe('09:00 to 17:00 on Sun and Sat')
  })
})
