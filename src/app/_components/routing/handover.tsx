'use client'

import { useState } from 'react'
import { Badge, type BadgeTone } from '@/components/arc/badge/badge'
import { Button } from '@/components/arc/button/button'
import { Tooltip } from '@/components/arc/tooltip/tooltip'
import { useToast } from '@/components/notifications'
import type { BgpHandover } from '@/types/bgp'
import { asLabel } from './state'

/** How a probe's network hands traffic to the next: over an exchange, a private link (PNI) or transit. */

const TONE: Record<BgpHandover['kind'], BadgeTone> = {
  exchange: 'info', pni: 'success', 'likely-pni': 'success', transit: 'neutral', own: 'neutral', unclear: 'neutral',
}

export function handoverLabel(handover: BgpHandover): string {
  switch (handover.kind) {
    case 'exchange': return `IX · ${handover.exchange}`
    case 'pni': return 'PNI'
    case 'likely-pni': return 'Likely PNI'
    case 'transit': return 'Transit'
    case 'own': return 'Own network'
    case 'unclear': return handover.why === 'looking-up' ? 'Checking' : handover.why === 'no-handover' ? 'Unknown' : 'IX or PNI'
  }
}

/** The same in full, for the tooltip. */
function handoverName(handover: BgpHandover): string {
  switch (handover.kind) {
    case 'exchange': return `Internet exchange · ${handover.exchange}`
    case 'pni': return 'Private network interconnect'
    case 'likely-pni': return 'Likely private network interconnect'
    case 'unclear': return handoverLabel(handover) === 'IX or PNI' ? 'Internet exchange or private network interconnect' : handoverLabel(handover)
    default: return handoverLabel(handover)
  }
}

function few(names: readonly string[]): string {
  return names.slice(0, 3).join(', ') + (names.length > 3 ? ` and ${names.length - 3} more` : '')
}

/** What the trace showed, and how sure it makes it. */
export function handoverNote(handover: BgpHandover): string {
  const places = handover.facilities.length > 0 ? ` Both are in ${few(handover.facilities)}.` : ''
  switch (handover.kind) {
    case 'exchange':
      return `Hop ${handover.hop} answered from the exchange’s own addresses.${handover.confirmed ? ' You confirmed a private network interconnect between them, but this trace did not take it.' : ''}`
    case 'pni':
      return `You confirmed this private link.${places}`
    case 'likely-pni':
      return `Hands over directly at hop ${handover.hop}, with no exchange address.${places} A paid private link looks the same.`
    case 'transit':
      return 'Goes through another network to reach the one announcing the prefix.'
    case 'own':
      return 'Announced by the probe’s own network.'
    case 'unclear':
      switch (handover.why) {
        case 'looking-up': return 'Still looking up the networks on the way.'
        case 'no-answer': return 'The hop between the two networks did not answer.'
        case 'destination': return 'The destination was the first to answer past the probe’s network, so the link itself was not seen.'
        case 'no-facility': return `They share ${few(handover.sharedExchanges)} but no data centre listed in PeeringDB.`
        case 'no-exchanges': return 'The exchanges could not be read from PeeringDB.'
        default: return 'The trace did not show where it left the probe’s network.'
      }
  }
}

export function HandoverBadge({ handover, names, probe }: { handover: BgpHandover; names: Record<number, string>; probe?: string }) {
  const { from, to } = handover
  return (
    <Tooltip
      content={
        <span className="block space-y-1.5 text-xs leading-relaxed">
          <strong className="block text-sm">{handoverName(handover)}</strong>
          {from && to && <span className="block break-words">{asLabel(from, names)} → {asLabel(to, names)}</span>}
          <span className="block">{handoverNote(handover)}</span>
          {probe && <span className="block opacity-75">From {probe}</span>}
        </span>
      }
    >
      <span className="inline-flex max-w-full">
        <Badge size="sm" tone={TONE[handover.kind]}>{handoverLabel(handover)}</Badge>
      </span>
    </Tooltip>
  )
}

/** Say that two networks have a PNI, or take that back. Only where there is a pair to say it of. */
export function ConfirmPni({ handover, names, onChanged }: { handover: BgpHandover; names: Record<number, string>; onChanged: () => Promise<void> | void }) {
  const { notify, reportError } = useToast()
  const [busy, setBusy] = useState(false)
  const { from, to, confirmed } = handover
  if (!from || !to || (!confirmed && (handover.kind === 'exchange' || handover.why === 'looking-up'))) return null

  const save = async () => {
    setBusy(true)
    try {
      const response = await fetch('/api/bgp', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pni: { from, to, confirmed: !confirmed } }),
      })
      const body = await response.json().catch(() => null)
      if (!response.ok) throw new Error(body?.error ?? `Server responded ${response.status}`)
      notify({ tone: 'success', title: confirmed ? 'PNI no longer confirmed' : 'PNI confirmed', detail: `${asLabel(from, names)} and ${asLabel(to, names)}` })
      await onChanged()
    } catch (error) {
      reportError('Could not save the PNI', error)
    } finally {
      setBusy(false)
    }
  }
  return <Button variant="ghost" size="sm" loading={busy} onClick={() => void save()}>{confirmed ? 'Not a PNI' : 'Confirm PNI'}</Button>
}

/** Handovers that say the same of the same two networks, once. */
export function distinctHandovers(handovers: readonly BgpHandover[]): BgpHandover[] {
  return [...new Map(handovers.map(each => [[handoverLabel(each), each.from, each.to].join('|'), each])).values()]
}
