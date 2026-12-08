import type { MonitorKind } from '@/lib/targets/kinds'
import { bestScore } from './fuzzy'

/**
 * What the quick switcher lists, and in what order. Pure: the dashboard says
 * what there is (its pages, monitors, groups and actions) and the typing
 * decides which of it shows.
 */

export type SwitcherKind = 'page' | 'monitor' | 'group' | 'action'

export interface SwitcherItem {
  /** `page:monitors`, `monitor:<id>`, `group:<path>`, `action:<name>`: also what is remembered as recent. */
  key: string
  kind: SwitcherKind
  label: string
  /** Under the label: a monitor's address, a group's path, what a page is. */
  detail?: string
  /** Other words it can be found by. */
  keywords?: string[]
  /** A monitor's kind, for its icon. */
  monitorKind?: MonitorKind
  /** A monitor's state, for its dot. */
  state?: 'up' | 'down' | 'degraded' | 'paused' | 'hold' | 'pending'
  /** Why it cannot be opened now, shown beside it: a tool that is switched off. */
  off?: string
  /** Greyed out and skipped by the arrow keys: there is nothing to do with it. */
  disabled?: boolean
}

export interface SwitcherSection {
  heading: string
  items: SwitcherItem[]
}

const HEADINGS: Record<SwitcherKind, string> = { page: 'Pages', monitor: 'Monitors', group: 'Groups', action: 'Actions' }

/** The most of one kind shown while typing, so a long list of monitors does not push the rest away. */
export const MOST_PER_SECTION = 12

/** What a page's best match is worth over another kind's, in ordering the sections. */
const PAGE_BONUS = 5

/** Only places are remembered as recent: not an action, which does something and is gone. */
export const isRememberable = (key: string) => !key.startsWith('action:')

/**
 * With nothing typed: the places opened lately, then the pages, then the
 * actions. Typing: what matches, in sections ordered by their best match.
 */
export function arrangeSwitcher(items: SwitcherItem[], query: string, recent: string[]): SwitcherSection[] {
  if (query.trim() === '') {
    const byKey = new Map(items.map(item => [item.key, item]))
    const recents = recent.map(key => byKey.get(key)).filter((item): item is SwitcherItem => !!item)
    const shown = new Set(recents.map(item => item.key))
    return [
      { heading: 'Recent', items: recents },
      { heading: HEADINGS.page, items: items.filter(item => item.kind === 'page' && !shown.has(item.key)) },
      { heading: HEADINGS.action, items: items.filter(item => item.kind === 'action') },
    ].filter(section => section.items.length > 0)
  }

  const sections = (Object.keys(HEADINGS) as SwitcherKind[]).map(kind => {
    const scored = items
      .map((item, index) => ({ item, index, score: item.kind === kind ? bestScore(query, [item.label, item.detail, ...(item.keywords ?? [])]) : null }))
      .filter((entry): entry is { item: SwitcherItem; index: number; score: number } => entry.score !== null)
      .sort((a, b) => b.score - a.score || a.index - b.index)
    // A page that matches as well as a monitor does comes first: it is what is usually meant.
    const best = (scored[0]?.score ?? -Infinity) + (kind === 'page' ? PAGE_BONUS : 0)
    return { heading: HEADINGS[kind], items: scored.slice(0, MOST_PER_SECTION).map(entry => entry.item), best }
  })
  return sections
    .filter(section => section.items.length > 0)
    .sort((a, b) => b.best - a.best)
    .map(({ heading, items: each }) => ({ heading, items: each }))
}

/** The items as one list, in the order the arrow keys walk them. */
export function flatten(sections: SwitcherSection[]): SwitcherItem[] {
  return sections.flatMap(section => section.items)
}

/** The next item the arrow keys land on from `from`, skipping what cannot be opened, wrapping at the ends. -1 when none can be. */
export function stepThrough(items: SwitcherItem[], from: number, direction: 1 | -1): number {
  for (let step = 1; step <= items.length; step++) {
    const index = (((from + direction * step) % items.length) + items.length) % items.length
    if (!items[index].disabled) return index
  }
  return -1
}
