'use client'

import { useEffect, useState } from 'react'
import { ExternalLink, Network } from 'lucide-react'
import { TextShimmer } from '@/components/arc/text-shimmer/text-shimmer'
import type { NetworkOf } from '@/lib/networks/lookup'
import { ownerName } from '@/lib/networks/owner'
import { useMask } from '../privacy/use-privacy'

interface Found {
  enabled: boolean
  address: string | null
  network: NetworkOf | null
}

/**
 * Who runs the address a monitor is measured at: its network's ASN (a link to
 * IPinfo, which says more about it), the name it is registered under, and the
 * exchange it sits on when it is on one. While addresses are hidden the link
 * goes to the network rather than the address, so no address reaches the
 * browser's status bar. Says nothing for a monitor that measures no address of
 * its own, or when looking networks up is off in Settings, Privacy.
 */
export function NetworkLine({
  targetId,
  probe,
  family,
  refreshKey,
}: {
  targetId: string
  probe?: string
  family?: 4 | 6 | null
  /** Changes when a new reading lands, which is when what it resolved to may have changed. */
  refreshKey?: string | number
}) {
  const mask = useMask()
  const [loaded, setLoaded] = useState<{ key: string; targetId: string; found: Found | null } | null>(null)
  const key = `${targetId}|${probe ?? ''}|${family ?? ''}|${refreshKey ?? ''}`

  useEffect(() => {
    let current = true
    const query = new URLSearchParams()
    if (probe) query.set('probe', probe)
    if (family) query.set('family', String(family))
    fetch(`/api/targets/${targetId}/network?${query}`)
      .then(response => (response.ok ? (response.json() as Promise<Found>) : null))
      .catch(() => null)
      .then(found => { if (current) setLoaded({ key, targetId, found }) })
    return () => { current = false }
  }, [targetId, probe, family, key])

  // Until the first answer, a shimmer holds the place, at the height of the
  // line, so the header does not jump. Moving to another probe or family keeps
  // the last answer on screen until the new one is in, rather than flashing
  // the shimmer and nudging the page each time.
  const icon = <Network size={14} strokeWidth={1.75} className="shrink-0 text-faint" aria-hidden />
  if (!loaded || loaded.targetId !== targetId) {
    return (
      <span className="flex h-5 items-center gap-1.5 overflow-hidden">
        {icon}
        <TextShimmer className="text-xs">Looking up who runs it</TextShimmer>
      </span>
    )
  }
  const found = loaded.found
  if (!found || !found.enabled || !found.network) return null
  const { network } = found

  if ('private' in network) {
    return (
      <span className="flex items-center gap-1.5 text-sm text-muted-foreground">
        {icon}
        Private address
      </span>
    )
  }

  const href = network.asn !== null
    ? mask.hidden ? `https://ipinfo.io/AS${network.asn}` : `https://ipinfo.io/${network.address}`
    : null
  const name = network.name ? mask.text(network.name) : null
  const owner = name ? ownerName(name) : null

  return (
    <span className="flex min-w-0 max-w-full items-center gap-1.5 text-sm text-muted-foreground">
      {icon}
      {network.asn !== null && href && (
        <a
          href={href}
          target="_blank"
          rel="noreferrer"
          className="inline-flex shrink-0 items-center gap-1 font-mono text-foreground underline-offset-2 hover:underline"
        >
          AS{network.asn}
          <ExternalLink size={11} strokeWidth={1.75} className="text-faint" aria-hidden />
          <span className="sr-only">on IPinfo, opens in a new tab</span>
        </a>
      )}
      {owner && (
        <span className="min-w-0 truncate" title={name ?? undefined}>
          {owner}
        </span>
      )}
      {network.exchange && <span className="shrink-0 text-faint">on {network.exchange}</span>}
    </span>
  )
}
