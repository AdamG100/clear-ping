import type { BlacklistHit, BlacklistReading } from '@/types/probe'
import { blacklistById } from './lists'
import { hitsOf, resultsOf } from './standing'

/**
 * A reading as the rows of the table on a check's page: one for each list
 * asked, with what is known of the list, listed ones first, then those that did
 * not answer, then the rest A to Z. Pure.
 */

export type BlacklistFilter = 'all' | 'listed' | 'clean' | 'unanswered'

export interface BlacklistRow {
  id: string
  name: string
  zone: string
  kind: 'ip' | 'domain'
  ipv6: boolean
  /** Where to look an entry up and ask for removal. */
  url: string
  state: 'listed' | 'clean' | 'unanswered'
  hits: BlacklistHit[]
  /** How many addresses the list has. */
  listedCount: number
  why?: string
}

const ORDER = { listed: 0, unanswered: 1, clean: 2 } as const

export function blacklistRows(reading: BlacklistReading | undefined): BlacklistRow[] {
  return resultsOf(reading)
    .map((result): BlacklistRow => {
      const list = blacklistById(result.list)
      return {
        id: result.list,
        name: list?.name ?? result.list,
        zone: list?.zone ?? result.list,
        kind: list?.kind ?? 'ip',
        ipv6: list?.ipv6 ?? false,
        url: list?.url ?? '',
        state: result.state,
        hits: result.hits ?? [],
        listedCount: hitsOf(result),
        ...(result.why ? { why: result.why } : {}),
      }
    })
    .sort((a, b) => ORDER[a.state] - ORDER[b.state] || a.name.localeCompare(b.name, 'en', { sensitivity: 'base' }))
}

export function filterRows(rows: BlacklistRow[], filter: BlacklistFilter): BlacklistRow[] {
  return filter === 'all' ? rows : rows.filter(row => row.state === filter)
}

export function countRows(rows: BlacklistRow[]): Record<BlacklistFilter, number> {
  return {
    all: rows.length,
    listed: rows.filter(row => row.state === 'listed').length,
    clean: rows.filter(row => row.state === 'clean').length,
    unanswered: rows.filter(row => row.state === 'unanswered').length,
  }
}

/** What the table is of: how many lists, of which kinds, and whether Microsoft's are among them. */
export function summaryOf(rows: BlacklistRow[]) {
  return {
    lists: rows.length,
    ip: rows.filter(row => row.kind === 'ip').length,
    domain: rows.filter(row => row.kind === 'domain').length,
    snds: rows.some(row => row.id.startsWith('snds-')),
    listed: rows.filter(row => row.state === 'listed').length,
  }
}
