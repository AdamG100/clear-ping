'use client'

import { Fragment, useState } from 'react'
import { ChevronDown, ExternalLink } from 'lucide-react'
import { Badge } from '@/components/arc/badge/badge'
import type { BlacklistHistory } from '@/lib/probes/blacklist/history'
import type { BlacklistRow } from '@/lib/probes/blacklist/rows'
import { cn } from '@/lib/utils'
import { LastCheck } from '../monitors/last-check'
import { Masked } from '../privacy/masked'
import type { BlacklistList } from '@/lib/probes/blacklist/lists'
import { BlacklistWeek } from './blacklist-week'
import { AddSndsKey } from './snds-key-button'

/**
 * The lists a check asked, one row each: what the list is, how it answered,
 * when, how many addresses it has, the last week of that, and where to ask for
 * removal. A row that has addresses opens to them, with the codes and the
 * list's own reason. The table scrolls sideways inside its card on a narrow
 * screen, so the page never does.
 */

const HEAD = 'px-3 py-2 text-left text-xs font-medium text-muted-foreground whitespace-nowrap'
const CELL = 'px-3 py-3 align-top'

const TYPE_LABEL = (row: BlacklistRow) => (row.kind === 'domain' ? 'Domain' : row.ipv6 ? 'IPv4 + IPv6' : 'IPv4')

interface BlacklistTableProps {
  rows: BlacklistRow[]
  /** How many addresses and domains the check covers. */
  addresses: number
  checkedAt: Date | number | undefined
  history: BlacklistHistory | null
  emptyMessage: string
  /** Microsoft's lists, which are asked only with a key: shown greyed after the answered ones, with where to add it. */
  keyRequired?: { lists: BlacklistList[]; canAdd: boolean }
}

export function BlacklistTable({ rows, addresses, checkedAt, history, emptyMessage, keyRequired }: BlacklistTableProps) {
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set())
  const toggle = (id: string) =>
    setOpen(held => {
      const next = new Set(held)
      if (!next.delete(id)) next.add(id)
      return next
    })

  if (rows.length === 0 && !keyRequired) return <p className="px-4 py-6 text-sm text-muted-foreground">{emptyMessage}</p>

  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[58rem] border-collapse text-sm text-foreground">
        <caption className="sr-only">Blocklists asked, and how each answered</caption>
        <thead>
          <tr className="border-y border-border">
            <th scope="col" className={HEAD}>Blacklist</th>
            <th scope="col" className={HEAD}>Type</th>
            <th scope="col" className={HEAD}>Status</th>
            <th scope="col" className={HEAD}>Last test</th>
            <th scope="col" className={cn(HEAD, 'text-right')}>Listings</th>
            <th scope="col" className={HEAD}>7 days</th>
            <th scope="col" className={HEAD}>Delisting</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-border">
          {rows.map(row => {
            const expandable = row.state === 'listed'
            const expanded = expandable && open.has(row.id)
            const detailId = `blacklist-hits-${row.id}`
            return (
              <Fragment key={row.id}>
                <tr className={cn(row.state === 'listed' && 'bg-[color-mix(in_srgb,var(--danger)_6%,transparent)]')}>
                  <td className={CELL}>
                    <span className="block font-medium">{row.name}</span>
                    <span className="block font-mono text-xs text-muted-foreground">{row.zone.startsWith('snds:') ? 'Microsoft SNDS' : row.zone}</span>
                  </td>
                  <td className={CELL}>
                    <Badge size="sm" tone={row.kind === 'domain' ? 'info' : 'neutral'}>{TYPE_LABEL(row)}</Badge>
                  </td>
                  <td className={CELL}>
                    {row.state === 'listed' ? (
                      <button
                        type="button"
                        onClick={() => toggle(row.id)}
                        aria-expanded={expanded}
                        aria-controls={detailId}
                        className="inline-flex cursor-pointer items-center gap-1.5 rounded-full outline-none focus-visible:ring-2 focus-visible:ring-(--focus-color)"
                      >
                        <Badge size="sm" tone="danger" icon={<span className="size-1.5 rounded-full bg-current" />}>
                          Listed on {row.listedCount}
                        </Badge>
                        <ChevronDown size={14} strokeWidth={1.75} aria-hidden="true" className={cn('text-muted-foreground transition-transform', !expanded && '-rotate-90')} />
                      </button>
                    ) : row.state === 'clean' ? (
                      <Badge size="sm" tone="success" icon={<span className="size-1.5 rounded-full bg-current" />}>Clean</Badge>
                    ) : (
                      <span className="block max-w-64">
                        <Badge size="sm" tone="warning" icon={<span className="size-1.5 rounded-full bg-current" />}>Not answering</Badge>
                        {row.why && <span className="mt-1 block text-xs text-muted-foreground">{row.why}</span>}
                      </span>
                    )}
                  </td>
                  <td className={cn(CELL, 'whitespace-nowrap text-xs text-muted-foreground tabular-nums')}>
                    <LastCheck at={checkedAt} />
                  </td>
                  <td className={cn(CELL, 'whitespace-nowrap text-right tabular-nums')}>
                    {row.state === 'unanswered' ? (
                      <span className="text-muted-foreground">-</span>
                    ) : (
                      <span className={row.listedCount > 0 ? 'font-medium' : 'text-muted-foreground'} style={row.listedCount > 0 ? { color: 'var(--danger)' } : undefined}>
                        {row.listedCount}
                        {addresses > 1 && <span className="font-normal text-muted-foreground"> / {addresses}</span>}
                      </span>
                    )}
                  </td>
                  <td className={CELL}>
                    {history ? <BlacklistWeek days={history.lists[row.id] ?? Array(history.days).fill(0)} name={row.name} /> : <span className="text-xs text-muted-foreground">-</span>}
                  </td>
                  <td className={cn(CELL, 'whitespace-nowrap')}>
                    {row.url && (
                      <a
                        href={row.url}
                        target="_blank"
                        rel="noreferrer noopener"
                        className="inline-flex items-center gap-1 text-sm font-medium text-accent hover:underline"
                      >
                        Request removal
                        <ExternalLink size={14} strokeWidth={1.75} aria-hidden="true" />
                        <span className="sr-only"> from {row.name} (opens in a new tab)</span>
                      </a>
                    )}
                  </td>
                </tr>
                {expanded && (
                  <tr id={detailId} className="bg-background">
                    <td colSpan={7} className="px-3 py-3">
                      <ul className="divide-y divide-border" aria-label={`What ${row.name} has`}>
                        {row.hits.map((hit, index) => (
                          <li key={`${hit.address}-${index}`} className="flex flex-wrap items-baseline gap-x-4 gap-y-1 py-2">
                            <span className="font-mono text-xs"><Masked value={hit.address} /></span>
                            {hit.codes.map(code => <Badge key={code} size="sm" tone="danger">{code}</Badge>)}
                            <span className="min-w-0 text-sm">
                              {hit.meaning && hit.meaning.length > 0 && <span className="text-foreground">{hit.meaning.join('. ')} </span>}
                              {hit.reason && <span className="break-words text-muted-foreground">{hit.reason}</span>}
                            </span>
                          </li>
                        ))}
                      </ul>
                      {row.listedCount > row.hits.length && (
                        <p className="mt-2 text-xs text-muted-foreground">{row.listedCount - row.hits.length} more addresses are not shown.</p>
                      )}
                    </td>
                  </tr>
                )}
              </Fragment>
            )
          })}
          {keyRequired?.lists.map(list => (
            <tr key={list.id} className="text-muted-foreground">
              <td className={cn(CELL, 'opacity-60')}>
                <span className="block font-medium">{list.name}</span>
                <span className="block font-mono text-xs">Microsoft SNDS</span>
              </td>
              <td className={cn(CELL, 'opacity-60')}>
                <Badge size="sm" tone="neutral">IPv4</Badge>
              </td>
              <td className={cn(CELL, 'opacity-60')}>
                <Badge size="sm" tone="neutral">Key required</Badge>
              </td>
              <td className={cn(CELL, 'whitespace-nowrap text-xs opacity-60')}>-</td>
              <td className={cn(CELL, 'whitespace-nowrap text-right opacity-60')}>-</td>
              <td className={CELL} />
              <td className={cn(CELL, 'whitespace-nowrap')}>
                <AddSndsKey canAdd={keyRequired.canAdd} variant="ghost" />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
