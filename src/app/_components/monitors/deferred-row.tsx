'use client'

import { useEffect, useRef, useState, type ReactNode } from 'react'

/**
 * Draw a monitor row while it is near the screen.
 *
 * Every row is some sixty elements, with a checkbox, a menu and a tooltip of
 * its own, so a long list made the page slow to open, to search and to fold.
 * Keep its measured space when it leaves view, so scrolling through the
 * whole list doesn't make every future update touch every menu and chart.
 * Tabbing onto the space draws the row and puts focus on it.
 */

/** A row's height: min-h-14. */
const ROW_HEIGHT_PX = 56
/** How far beyond the screen rows are already drawn. */
const MARGIN = '400px 0px'

type VisibilityChange = (entry: IntersectionObserverEntry) => void
const wanted = new WeakMap<Element, VisibilityChange>()
let observer: IntersectionObserver | undefined

function watch(element: Element, onChange: VisibilityChange): () => void {
  observer ??= new IntersectionObserver(
    entries => {
      for (const entry of entries) wanted.get(entry.target)?.(entry)
    },
    { rootMargin: MARGIN }
  )
  wanted.set(element, onChange)
  observer.observe(element)
  return () => {
    wanted.delete(element)
    observer?.unobserve(element)
  }
}

export function DeferredRow({ children }: { children: ReactNode }) {
  const [space, setSpace] = useState<number | null>(typeof IntersectionObserver === 'undefined' ? null : ROW_HEIGHT_PX)
  const drawn = space === null
  const toFocus = useRef(false)
  const holder = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const element = holder.current
    if (!element || typeof IntersectionObserver === 'undefined') return
    return watch(element, entry => {
      if (entry.isIntersecting) setSpace(null)
      // Keep the active control and the grip holding pointer capture alive.
      else if (!element.contains(document.activeElement) && !element.closest('[data-lifted]')) {
        setSpace(entry.boundingClientRect.height || ROW_HEIGHT_PX)
      }
    })
  }, [])

  // Focus arrived on the space: it is the row now.
  useEffect(() => {
    if (drawn && toFocus.current) {
      toFocus.current = false
      holder.current?.querySelector<HTMLElement>('[role="row"]')?.focus()
    }
  }, [drawn])

  if (!drawn) {
    return (
      <div
        ref={holder}
        role="row"
        aria-label="Monitor"
        tabIndex={0}
        style={{ height: space }}
        onFocus={() => {
          toFocus.current = true
          setSpace(null)
        }}
      />
    )
  }
  return <div ref={holder}>{children}</div>
}
