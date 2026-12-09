/**
 * How often the blocklists are asked. They ban whoever asks too often, so it is
 * slow, and a setting of the monitor rather than its interval.
 */
export const DEFAULT_BLACKLIST_HOURS = 6
export const MIN_BLACKLIST_HOURS = 1
export const MAX_BLACKLIST_HOURS = 24

export function blacklistCheckSeconds(hours: number | undefined): number {
  const chosen = hours !== undefined && Number.isFinite(hours) ? hours : DEFAULT_BLACKLIST_HOURS
  return Math.min(MAX_BLACKLIST_HOURS, Math.max(MIN_BLACKLIST_HOURS, chosen)) * 3600
}
