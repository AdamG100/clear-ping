'use client'

import { useEffect, useState } from 'react'
import type { feed, network, performance, validation } from '@/lib/bgp/insights'
import type { history } from '@/lib/bgp/history'
import type { BgpHandovers } from '@/types/bgp'
import { Badge } from '@/components/arc/badge/badge'

export const PANEL = 'min-w-0 rounded-3xl border border-border bg-card p-4 text-foreground @2xl/main:p-6'
export const FIELD = 'max-w-full rounded-xl border border-border bg-background px-3 py-2 text-sm text-foreground'
export const NOTE = 'text-xs leading-5 text-muted-foreground'
export const HEAD = 'flex flex-wrap items-center justify-between gap-3'
export const TABLE = 'w-full text-left text-sm tabular-nums [&_td]:p-3 [&_th]:p-3 [&_th]:text-xs [&_th]:font-medium [&_th]:text-muted-foreground [&_tr]:border-b [&_tr]:border-border'

interface Views {
  history: Awaited<ReturnType<typeof history>>
  network: Awaited<ReturnType<typeof network>>
  events: Awaited<ReturnType<typeof feed>>
  handovers: BgpHandovers
  validation: Awaited<ReturnType<typeof validation>>
  performance: Awaited<ReturnType<typeof performance>>
}

export type Change = Views['events'][number]
export type Checks = Views['validation']

export function useInsight<K extends keyof Views>(view: K, params: Record<string, string> = {}, enabled = true) {
  const url = '/api/bgp?' + new URLSearchParams({ view, ...params })
  const [result, setResult] = useState<{ url: string; data: Views[K] | null }>()
  useEffect(() => {
    if (!enabled) return
    const controller = new AbortController()
    let pending = false
    async function load() {
      if (pending) return
      pending = true
      try {
        const response = await fetch(url, { signal: controller.signal, cache: 'no-store' })
        if (!response.ok) throw new Error()
        const data = await response.json()
        if (!controller.signal.aborted) setResult({ url, data })
      } catch {
        if (!controller.signal.aborted) setResult({ url, data: null })
      } finally {
        pending = false
      }
    }
    void load()
    const timer = setInterval(() => { if (!document.hidden) void load() }, view === 'network' ? 900000 : view === 'events' ? 20000 : 60000)
    return () => { controller.abort(); clearInterval(timer) }
  }, [url, enabled, view])
  return enabled && result?.url === url ? result.data : undefined
}

export function Pending({ failed }: { failed: boolean }) {
  return <p role="status" className={NOTE}>{failed ? 'Data unavailable. Retrying automatically.' : 'Loading observations…'}</p>
}

export function OriginBadges({ checks, prefix, asn }: { checks?: Checks | null; prefix: string; asn: number }) {
  const matches = checks?.filter(c => c.watched === prefix && c.asn === asn)
  if (!matches?.length) return <Rpki status={checks === null ? 'unavailable' : undefined} />
  return <>{matches.map(check => <span key={check.prefix} className="inline-flex flex-wrap items-center gap-1 text-xs">
    {check.prefix !== prefix && check.prefix}
    <Rpki status={check.status} />
  </span>)}</>
}

export function Rpki({ status }: { status?: string }) {
  const invalid = status?.startsWith('invalid')
  const label = status === 'valid' ? 'Valid' : status === 'invalid_asn' ? 'Invalid ASN' : status === 'invalid_length' ? 'Invalid length'
    : invalid ? 'Invalid' : status === 'unknown' ? 'No ROA' : status ? 'Unavailable' : 'Checking'
  return <Badge size="sm" tone={status === 'valid' ? 'success' : invalid ? 'danger' : 'neutral'}>RPKI · {label}</Badge>
}
