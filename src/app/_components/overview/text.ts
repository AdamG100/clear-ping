import { formatInZone } from '@/lib/time-zone'

/** The size every icon on the page is drawn at. */
export const ICON = { size: 16, strokeWidth: 1.75, 'aria-hidden': true } as const

export const plural = (count: number, one: string, many = `${one}s`) => `${count} ${count === 1 ? one : many}`

/** A short list of names: "A, B and 3 more". */
export function nameList(names: string[], shown = 3): string {
  if (names.length <= shown) return names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : names[0] ?? ''
  return `${names.slice(0, shown).join(', ')} and ${names.length - shown} more`
}

/** A time of day, in the zone the dashboard shows times in. */
export const clock = (time: number) => formatInZone(time, undefined, { hour: '2-digit', minute: '2-digit' })
