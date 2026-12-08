'use client'

import { useCallback, useMemo } from 'react'
import { usePathname } from 'next/navigation'
import { pageFromPath, pathOf, pathOfSelection, selectionFromPath, type DashboardPage, type DashboardSelection } from '@/lib/dashboard-pages'

type How = 'push' | 'replace'

/**
 * Which page the dashboard is showing, read from the address, and a way to
 * go to another.
 *
 * Going is `history.pushState`, which Next.js follows: the address changes
 * and `usePathname` with it, but nothing is loaded and the dashboard is not
 * mounted afresh, so its targets, charts and sidebar stay as they are. Back
 * and forward move between pages the same way.
 *
 * Where the address is a monitor or a group's chart rather than a page,
 * `page` is null and `selection` says which.
 */
export function useDashboardPage(): {
  page: DashboardPage | null
  selection: DashboardSelection | null
  goTo: (page: DashboardPage | null, how?: How) => void
  goToSelection: (selection: DashboardSelection | null, how?: How) => void
  goToPath: (path: string, how?: How) => void
} {
  const pathname = usePathname() ?? '/'
  const page = useMemo(() => pageFromPath(pathname), [pathname])
  const selection = useMemo(() => (page ? null : selectionFromPath(pathname)), [page, pathname])

  const goToPath = useCallback((path: string, how: How = 'push') => {
    if (path === window.location.pathname) return
    if (how === 'push') window.history.pushState(null, '', path)
    else window.history.replaceState(null, '', path)
  }, [])
  const goTo = useCallback((next: DashboardPage | null, how: How = 'push') => goToPath(pathOf(next), how), [goToPath])
  const goToSelection = useCallback(
    (next: DashboardSelection | null, how: How = 'push') => goToPath(next ? pathOfSelection(next) : '/', how),
    [goToPath]
  )

  return { page, selection, goTo, goToSelection, goToPath }
}
