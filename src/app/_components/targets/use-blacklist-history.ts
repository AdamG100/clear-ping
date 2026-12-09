'use client'

import { useEffect, useState } from 'react'
import type { BlacklistHistory } from '@/lib/probes/blacklist/history'

/**
 * The week of listings of a blacklist check, for the "7 days" column: read
 * again whenever the check has a newer reading. Null until it arrives, or when
 * it cannot be had (the column is then simply empty).
 */
export function useBlacklistHistory(targetId: string, checkedAt: Date | number | undefined): BlacklistHistory | null {
  const [history, setHistory] = useState<{ id: string; at: number | undefined; data: BlacklistHistory } | null>(null)
  const at = checkedAt === undefined ? undefined : new Date(checkedAt).getTime()

  useEffect(() => {
    let live = true
    fetch(`/api/targets/${targetId}/blacklist`, { cache: 'no-store' })
      .then(response => (response.ok ? response.json() : null))
      .then((data: BlacklistHistory | null) => {
        if (live && data) setHistory({ id: targetId, at, data })
      })
      .catch(() => {})
    return () => {
      live = false
    }
  }, [targetId, at])

  return history?.id === targetId ? history.data : null
}
