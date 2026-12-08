'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import type { OverviewReport } from '@/types/overview'
import { keepUnchanged } from '@/lib/keep-unchanged'

/**
 * Reading a whole day of every target is more work than anything else the
 * dashboard asks for, and a minute changes little of a day, so it is asked
 * for again at most this often, however often new readings arrive.
 */
const REFRESH_MS = 60_000

/** How soon it is asked for again when the latest readings say the day is behind: a spell it has going on is over. */
const BEHIND_MS = 15_000

/**
 * The last 24 hours, for the overview, read again as new readings come in.
 * `refreshKey` moves on whenever any target has been probed. `isBehind` says
 * whether the latest readings already disagree with the day held: then it is
 * read sooner.
 * New readings that come too soon are not dropped: the day is read once the
 * wait is up.
 */
export function useOverview(refreshKey: number, reportError: (title: string, error?: unknown) => void, isBehind?: (report: OverviewReport) => boolean) {
  const [report, setReport] = useState<OverviewReport | null>(null)
  const lastAsked = useRef(0)
  const asking = useRef(false)

  const load = useCallback(async () => {
    if (asking.current) return
    asking.current = true
    lastAsked.current = Date.now()
    try {
      const response = await fetch('/api/overview')
      if (response.ok) {
        const read: OverviewReport = await response.json()
        setReport(held => keepUnchanged(held, read))
      }
      else reportError('Could not load the overview', `Server responded ${response.status}`)
    } catch (error) {
      reportError('Could not load the overview', error)
    } finally {
      asking.current = false
    }
  }, [reportError])

  const behind = report !== null && !!isBehind?.(report)

  useEffect(() => {
    const wait = lastAsked.current + (behind ? BEHIND_MS : REFRESH_MS) - Date.now()
    if (wait <= 0) {
      void load()
      return
    }
    const timer = setTimeout(() => void load(), wait)
    return () => clearTimeout(timer)
  }, [load, refreshKey, behind])

  return report
}
