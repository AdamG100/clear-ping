'use client'

import { useEffect, useState } from 'react'
import { Alert } from '@/components/arc/alert/alert'
import type { Target } from '@/types/probe'

/**
 * Says why a domain expiry monitor has no readings when the registry of its
 * top-level domain has no RDAP service: it cannot be looked up, which is not
 * the same as being down, and so it is grey and says so, with nothing to alert on.
 */
export function DomainNotice({ target }: { target: Pick<Target, 'id' | 'host'> }) {
  const [answer, setAnswer] = useState<{ suffix: string; supported: boolean | null } | null>(null)

  useEffect(() => {
    let current = true
    void (async () => {
      try {
        const response = await fetch(`/api/targets/${target.id}/domain`, { cache: 'no-store' })
        if (response.ok && current) setAnswer((await response.json()) as { suffix: string; supported: boolean | null })
      } catch {
        // Nothing to say is better than a wrong thing.
      }
    })()
    return () => { current = false }
  }, [target.id, target.host])

  if (answer?.supported !== false) return null
  return (
    <Alert tone="info" title="This domain can't be looked up">
      The registry for .{answer.suffix} does not offer an RDAP service, which is how ClearPing finds out when a domain
      expires. So there is nothing to show, and nothing to alert on. This is not the same as the domain being down.
    </Alert>
  )
}
