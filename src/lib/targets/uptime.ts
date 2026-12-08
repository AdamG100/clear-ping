/**
 * How a day's uptime is written and coloured, wherever it is shown: the
 * Monitors page, and the groups on the Overview. Pure, so the browser runs it.
 */

/** "99.6%", rounded down: 99.996 is not 100, and a day with an outage must not read as a perfect one. */
export function uptimeText(percent: number | null | undefined): string {
  if (percent === null || percent === undefined) return '—'
  return `${Math.floor(percent * 100) / 100}%`
}

/** The text colour of an uptime: green from 99.5, amber from 95, red below; grey where there is none. */
export function uptimeTone(percent: number | null | undefined): string {
  if (percent === null || percent === undefined) return 'text-muted-foreground'
  if (percent >= 99.5) return 'text-success'
  if (percent >= 95) return 'text-warning'
  return 'text-destructive'
}
