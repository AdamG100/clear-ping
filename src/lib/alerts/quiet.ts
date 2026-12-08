import type { QuietHours } from '@/types/alert-rules';
import { wallClock } from '@/lib/time-zone';

/**
 * Quiet hours: a stretch of the day when nothing is sent. Pure, so the form
 * can check what it is given and the tests can try every zone.
 */

const CLOCK = /^([01]\d|2[0-3]):([0-5]\d)$/;

/** "HH:MM" as minutes into the day; null when it is not a time. */
export function minutesOf(time: string): number | null {
  const match = CLOCK.exec(time);
  return match ? Number(match[1]) * 60 + Number(match[2]) : null;
}

/** The weekday (0 is Sunday) of a calendar date, which is the same in every zone. */
function weekdayOf(year: number, month: number, day: number): number {
  return new Date(Date.UTC(year, month - 1, day)).getUTCDay();
}

/**
 * Whether `at` falls in the quiet hours, by the clock in `zone`. A window that
 * ends before it starts runs past midnight, and belongs to the day it started
 * on: Friday 22:00 to 07:00 is quiet on Saturday morning too, whether or not
 * Saturday is ticked.
 */
export function inQuietHours(quiet: QuietHours | null | undefined, at: number, zone?: string): boolean {
  if (!quiet) return false;
  const from = minutesOf(quiet.from);
  const to = minutesOf(quiet.to);
  if (from === null || to === null || from === to) return false;

  const clock = wallClock(at, zone);
  const now = clock.hour * 60 + clock.minute;
  const today = weekdayOf(clock.year, clock.month, clock.day);
  const yesterday = (today + 6) % 7;
  const ticked = (day: number) => !quiet.days || quiet.days.length === 0 || quiet.days.includes(day);

  if (from < to) return now >= from && now < to && ticked(today);
  // Past midnight: the evening half is today's window, the morning half is yesterday's.
  return (now >= from && ticked(today)) || (now < to && ticked(yesterday));
}

/** Quiet hours in a phrase: "22:00 to 07:00 every day", "09:00 to 17:00 on Sat and Sun". */
export function describeQuietHours(quiet: QuietHours): string {
  const names = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const days = quiet.days && quiet.days.length > 0 && quiet.days.length < 7 ? [...quiet.days].sort() : null;
  const list = days?.map(day => names[day]) ?? [];
  const when = days ? ` on ${list.length > 1 ? `${list.slice(0, -1).join(', ')} and ${list.at(-1)}` : list[0]}` : ' every day';
  return `${quiet.from} to ${quiet.to}${when}`;
}

/** Check what was sent for quiet hours; the tidied value, or what is wrong with it. */
export function parseQuietHours(raw: unknown): { ok: true; quiet: QuietHours | null } | { ok: false; error: string } {
  if (raw === null) return { ok: true, quiet: null };
  const each = raw as { from?: unknown; to?: unknown; days?: unknown; allowEscalation?: unknown } | undefined;
  if (!each || typeof each !== 'object') return { ok: false, error: 'quietHours is { from: "22:00", to: "07:00", days?, allowEscalation? } or null' };
  if (typeof each.from !== 'string' || typeof each.to !== 'string' || minutesOf(each.from) === null || minutesOf(each.to) === null) {
    return { ok: false, error: 'quietHours from and to are times as HH:MM, such as 22:00' };
  }
  if (minutesOf(each.from) === minutesOf(each.to)) return { ok: false, error: 'quietHours from and to must be different times' };
  const quiet: QuietHours = { from: each.from, to: each.to };
  if (each.days !== undefined) {
    if (!Array.isArray(each.days) || !each.days.every(day => Number.isInteger(day) && day >= 0 && day <= 6)) {
      return { ok: false, error: 'quietHours days is a list of weekdays from 0 (Sunday) to 6 (Saturday)' };
    }
    const days = [...new Set(each.days as number[])].sort();
    if (days.length > 0 && days.length < 7) quiet.days = days;
  }
  if (each.allowEscalation !== undefined) {
    if (typeof each.allowEscalation !== 'boolean') return { ok: false, error: 'quietHours allowEscalation must be a boolean' };
    if (each.allowEscalation) quiet.allowEscalation = true;
  }
  return { ok: true, quiet };
}
