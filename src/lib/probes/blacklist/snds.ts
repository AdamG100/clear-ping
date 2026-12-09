import { isIpv4 } from '../host'
import type { BlacklistList } from './lists'

/**
 * Microsoft's Smart Network Data Services (SNDS) as three blocklists.
 *
 * SNDS has two CSV feeds, with no header row, fetched with the key an account
 * gets from "Automated Data Access":
 *
 *  - IP status: `first IP,last IP,Yes,comment` for each range Outlook is blocking.
 *  - Daily data: one row for each address that sent mail to Microsoft that day:
 *    `IP,activity start,activity end,RCPT,DATA,recipients,filter result,complaint
 *    rate,trap period start,trap period end,trap hits,sample HELO,sample MAIL FROM,comment`.
 *
 * This module only reads them and answers from what was read, and is pure: the
 * dashboard fetches them (`blacklists/snds.ts`) and puts them where a check
 * finds them, as it may not reach the database from here. An address that is in
 * neither feed is clean: SNDS only knows the addresses registered to the
 * account, and only reports those that sent to Microsoft that day.
 */

export interface SndsBlockedRange {
  first: number
  last: number
  reason?: string
}

export interface SndsDayRow {
  filter: string
  complaintRate?: string
  trapHits?: number
  comment?: string
}

/** One feed as read, or why it could not be. */
export type SndsFeed<T> = { ok: true; data: T } | { ok: false; why: string }

export interface SndsFeeds {
  blocked: SndsFeed<SndsBlockedRange[]>
  /** The latest day's rows, by address. */
  daily: SndsFeed<Map<string, SndsDayRow>>
}

/** Gives the feeds, or null while no key is set. */
export type SndsSource = () => Promise<SndsFeeds | null>

const SOURCE = Symbol.for('clearping.sndsSource')

type SourceGlobal = typeof globalThis & { [SOURCE]?: SndsSource }

/**
 * Where checks get the feeds: set once by the dashboard. Held on globalThis
 * because the scheduler and the routes are bundled apart. A process without one
 * (a probe agent, the standalone prober) has no key, so leaves the lists out.
 */
export function setSndsSource(source: SndsSource | undefined): void {
  ;(globalThis as SourceGlobal)[SOURCE] = source
}

export function sndsSource(): SndsSource | undefined {
  return (globalThis as SourceGlobal)[SOURCE]
}

/** CSV with quoted fields, `""` for a quote inside one, CRLF or LF, and blank lines left out. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = []
  let row: string[] = []
  let field = ''
  let quoted = false
  const input = text.replace(/^﻿/, '')

  const endRow = () => {
    row.push(field)
    field = ''
    if (row.some(cell => cell.trim() !== '')) rows.push(row.map(cell => cell.trim()))
    row = []
  }

  for (let index = 0; index < input.length; index++) {
    const char = input[index]
    if (quoted) {
      if (char === '"') {
        if (input[index + 1] === '"') {
          field += '"'
          index++
        } else quoted = false
      } else field += char
    } else if (char === '"') quoted = true
    else if (char === ',') {
      row.push(field)
      field = ''
    } else if (char === '\n') endRow()
    else if (char !== '\r') field += char
  }
  endRow()
  return rows
}

/** An IPv4 address as a number, or null if it is not one. */
export function ipv4Number(address: string): number | null {
  const value = address.trim()
  if (!isIpv4(value)) return null
  return value.split('.').reduce((sum, part) => sum * 256 + Number(part), 0)
}

const LOOKS_LIKE_PAGE = /^\s*<(?:!doctype|html|head|body|\?xml)/i

const notData = 'Microsoft answered with a page, not data: check the key'

/** The IP status feed: the ranges Outlook is blocking. An empty answer is nothing blocked. */
export function parseIpStatus(text: string): SndsFeed<SndsBlockedRange[]> {
  if (LOOKS_LIKE_PAGE.test(text)) return { ok: false, why: notData }
  const rows = parseCsv(text)
  const ranges: SndsBlockedRange[] = []
  for (const row of rows) {
    const first = ipv4Number(row[0] ?? '')
    const last = ipv4Number(row[1] ?? row[0] ?? '')
    if (first === null || last === null || last < first) continue
    if (row[2] && /^(no|false)$/i.test(row[2])) continue
    // The reason is the rest of the row, in case it was written with commas the feed did not quote.
    const reason = row.slice(3).filter(Boolean).join(', ').slice(0, 300)
    ranges.push({ first, last, ...(reason ? { reason } : {}) })
  }
  if (rows.length > 0 && ranges.length === 0) return { ok: false, why: 'Microsoft answered with something that is not a list of address ranges' }
  return { ok: true, data: ranges }
}

/** The daily data feed: how Outlook rated each address that sent to it, by address. */
export function parseDailyData(text: string): SndsFeed<Map<string, SndsDayRow>> {
  if (LOOKS_LIKE_PAGE.test(text)) return { ok: false, why: notData }
  const rows = parseCsv(text)
  const byAddress = new Map<string, SndsDayRow>()
  for (const row of rows) {
    const address = row[0] ?? ''
    if (ipv4Number(address) === null) continue
    const trapHits = Number.parseInt(row[10] ?? '', 10)
    const complaintRate = row[7]?.trim()
    const comment = row[13]?.trim()
    byAddress.set(address.trim(), {
      filter: (row[6] ?? '').trim().toLowerCase(),
      ...(complaintRate ? { complaintRate } : {}),
      ...(Number.isFinite(trapHits) ? { trapHits } : {}),
      ...(comment ? { comment: comment.slice(0, 300) } : {}),
    })
  }
  if (rows.length > 0 && byAddress.size === 0) return { ok: false, why: 'Microsoft answered with something that is not daily data' }
  return { ok: true, data: byAddress }
}

export type SndsAnswer = { state: 'clean' } | { state: 'listed'; reason: string } | { state: 'unknown'; why: string }

const FILTERS: Record<string, 'red' | 'yellow'> = { 'snds-red': 'red', 'snds-yellow': 'yellow' }

function describeDay(row: SndsDayRow): string {
  const parts = [`Outlook's filter rates it ${row.filter}`]
  if (row.complaintRate) parts.push(`complaint rate ${row.complaintRate}`)
  if (row.trapHits !== undefined && row.trapHits > 0) parts.push(`${row.trapHits} spam trap hit${row.trapHits === 1 ? '' : 's'}`)
  const text = parts.join(', ')
  return row.comment ? `${text}. ${row.comment}` : text
}

/** What one of the three lists says of one IPv4 address. */
export function askSnds(list: Pick<BlacklistList, 'id'>, address: string, feeds: SndsFeeds): SndsAnswer {
  if (list.id === 'snds-blocked') {
    if (!feeds.blocked.ok) return { state: 'unknown', why: feeds.blocked.why }
    const number = ipv4Number(address)
    const range = number === null ? undefined : feeds.blocked.data.find(each => number >= each.first && number <= each.last)
    return range ? { state: 'listed', reason: range.reason ?? 'Outlook is blocking mail from this address' } : { state: 'clean' }
  }
  const filter = FILTERS[list.id]
  if (!filter) return { state: 'unknown', why: 'not a Microsoft SNDS list' }
  if (!feeds.daily.ok) return { state: 'unknown', why: feeds.daily.why }
  const row = feeds.daily.data.get(address)
  return row?.filter === filter ? { state: 'listed', reason: describeDay(row) } : { state: 'clean' }
}
