'use client'

import { useMemo, type ReactNode } from 'react'
import { ExternalLink } from 'lucide-react'
import { Badge } from '@/components/arc/badge/badge'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/arc/popover/popover'
import { SortableDataTable, type DataColumn } from '@/components/arc/sortable-data-table/sortable-data-table'
import type { BlacklistHistory } from '@/lib/probes/blacklist/history'
import type { BlacklistList } from '@/lib/probes/blacklist/lists'
import type { BlacklistRow } from '@/lib/probes/blacklist/rows'
import { LastCheck } from '../monitors/last-check'
import { Masked } from '../privacy/masked'
import { BlacklistWeek } from './blacklist-week'
import { AddSndsKey } from './snds-key-button'

/**
 * The lists a check asked, one row each: what the list is, how it answered,
 * when, the last week of that, and where to ask for removal. Columns sort by
 * their header; a listed row's status opens a panel with the addresses, codes
 * and the list's own reason.
 */

/** How many addresses a status panel lists before saying how many more there are. */
const SHOWN_HITS = 5

/** Listed first, then not answering, then clean, then the lists that need a key. */
const RANK = { listed: 0, unanswered: 1, clean: 2, key: 3 } as const

const TYPE_LABEL = (row: BlacklistRow) => (row.kind === 'domain' ? 'Domain' : row.ipv6 ? 'IPv4 + IPv6' : 'IPv4')
const dot = <span className="size-1.5 rounded-full bg-current" />

type Item = {
  id: string
  name: string
  zone: string
  type: string
  /** What the Status column sorts by: the rank, then the name. */
  status: string
  checked: number | null
  week: number | null
  delisting: string
  row: BlacklistRow | null
  list: BlacklistList | null
}

interface BlacklistTableProps {
  rows: BlacklistRow[]
  checkedAt: Date | number | undefined
  history: BlacklistHistory | null
  emptyMessage: string
  /** Microsoft's lists, which are asked only with a key: shown greyed after the answered ones, with where to add it. */
  keyRequired?: { lists: BlacklistList[]; canAdd: boolean }
}

function Dimmed({ on, children }: { on: boolean; children: ReactNode }) {
  return on ? <span className="block text-muted-foreground opacity-60">{children}</span> : <>{children}</>
}

function StatusCell({ row }: { row: BlacklistRow }) {
  if (row.state === 'clean') return <Badge size="sm" tone="success" icon={dot}>Clean</Badge>
  const listed = row.state === 'listed'
  const badge = listed ? (
    <Badge size="sm" tone="danger" icon={dot}>Listed on {row.listedCount}</Badge>
  ) : (
    <Badge size="sm" tone="warning" icon={dot}>Not answering</Badge>
  )
  if (!listed && !row.why) return badge
  const more = row.listedCount - Math.min(row.hits.length, SHOWN_HITS)
  return (
    <Popover>
      <PopoverTrigger
        className="inline-flex cursor-pointer rounded-full outline-none focus-visible:ring-2 focus-visible:ring-(--focus-color)"
        aria-label={`${listed ? `What ${row.name} has` : `Why ${row.name} is not answering`}`}
      >
        {badge}
      </PopoverTrigger>
      <PopoverContent className="w-[min(26rem,calc(100vw-2rem))] text-sm text-foreground">
        {listed ? (
          <>
            <ul className="divide-y divide-border" aria-label={`What ${row.name} has`}>
              {row.hits.slice(0, SHOWN_HITS).map((hit, index) => (
                <li key={`${hit.address}-${index}`} className="space-y-1 py-2 first:pt-0 last:pb-0">
                  <span className="flex flex-wrap items-center gap-1.5">
                    <span className="font-mono text-xs"><Masked value={hit.address} /></span>
                    {hit.codes.map(code => <Badge key={code} size="sm" tone="danger">{code}</Badge>)}
                  </span>
                  {hit.meaning && hit.meaning.length > 0 && <span className="block">{hit.meaning.join('. ')}</span>}
                  {hit.reason && <span className="block break-words text-muted-foreground">{hit.reason}</span>}
                </li>
              ))}
            </ul>
            {more > 0 && <p className="mt-2 text-xs text-muted-foreground">+{more} more</p>}
          </>
        ) : (
          <p className="text-muted-foreground">{row.why}</p>
        )}
      </PopoverContent>
    </Popover>
  )
}

export function BlacklistTable({ rows, checkedAt, history, emptyMessage, keyRequired }: BlacklistTableProps) {
  const checked = checkedAt === undefined ? null : new Date(checkedAt).getTime()
  const items = useMemo<Item[]>(() => {
    const answered = rows.map((row): Item => {
      const days = history ? (history.lists[row.id] ?? []) : null
      return {
        id: row.id,
        name: row.name,
        zone: row.zone,
        type: TYPE_LABEL(row),
        status: `${RANK[row.state]} ${row.name}`,
        checked,
        week: days ? days.reduce((sum, count) => sum + count, 0) : null,
        delisting: row.url,
        row,
        list: null,
      }
    })
    const needKey = (keyRequired?.lists ?? []).map((list): Item => ({
      id: list.id,
      name: list.name,
      zone: 'Microsoft SNDS',
      type: 'IPv4',
      status: `${RANK.key} ${list.name}`,
      checked: null,
      week: null,
      delisting: '',
      row: null,
      list,
    }))
    return [...answered, ...needKey]
  }, [rows, keyRequired, history, checked])

  const columns = useMemo<DataColumn<Item>[]>(
    () => [
      {
        key: 'name',
        label: 'Blacklist',
        render: (_, item) => (
          <Dimmed on={!item.row}>
            <span className="block font-medium">{item.name}</span>
            <span className="block font-mono text-xs text-muted-foreground">{item.row?.zone.startsWith('snds:') ? 'Microsoft SNDS' : item.zone}</span>
          </Dimmed>
        ),
      },
      {
        key: 'type',
        label: 'Type',
        render: (_, item) => (
          <Dimmed on={!item.row}>
            <Badge size="sm" tone={item.type === 'Domain' ? 'info' : 'neutral'}>{item.type}</Badge>
          </Dimmed>
        ),
      },
      {
        key: 'status',
        label: 'Status',
        render: (_, item) =>
          item.row ? <StatusCell row={item.row} /> : <Dimmed on><Badge size="sm" tone="neutral">Key required</Badge></Dimmed>,
      },
      {
        key: 'checked',
        label: 'Last test',
        render: (_, item) => (item.row ? <span className="whitespace-nowrap text-xs text-muted-foreground"><LastCheck at={item.checked ?? undefined} /></span> : <Dimmed on>-</Dimmed>),
      },
      {
        key: 'week',
        label: 'Listings 7 days',
        render: (_, item) =>
          item.row && history ? (
            <BlacklistWeek days={history.lists[item.row.id] ?? Array(history.days).fill(0)} name={item.name} />
          ) : (
            <span className="text-xs text-muted-foreground">-</span>
          ),
      },
      {
        key: 'delisting',
        label: 'Delisting',
        sortable: false,
        render: (_, item) =>
          item.list ? (
            <AddSndsKey canAdd={keyRequired?.canAdd ?? false} variant="ghost" />
          ) : item.delisting ? (
            <a
              href={item.delisting}
              target="_blank"
              rel="noreferrer noopener"
              className="inline-flex items-center gap-1 whitespace-nowrap text-sm font-medium text-accent hover:underline"
            >
              Request removal
              <ExternalLink size={14} strokeWidth={1.75} aria-hidden="true" />
              <span className="sr-only"> from {item.name} (opens in a new tab)</span>
            </a>
          ) : null,
      },
    ],
    [history, keyRequired?.canAdd]
  )

  return (
    <SortableDataTable
      rows={items}
      columns={columns}
      rowKey="id"
      caption="Blacklists asked"
      emptyMessage={emptyMessage}
      defaultSort={{ key: 'status', direction: 'asc' }}
      itemName={{ one: 'list', other: 'lists' }}
      selectable={false}
    />
  )
}
