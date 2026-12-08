'use client'

import { useEffect, useRef, useState, type ReactNode } from 'react'

/**
 * A row of the Monitors table that is only drawn once it is near the screen.
 *
 * Every row is some sixty elements, with a checkbox, a menu and a tooltip of
 * its own, so a long list made the page slow to open, to search and to fold.
 * Until it is within a screenful of view a row is a space of the same height,
 * so nothing moves when it fills in, and once drawn it stays drawn. Tabbing
 * onto the space draws the row and puts focus on it, so the keyboard reaches
 * every row.
 */

/** A row's height: min-h-14. */
const ROW_HEIGHT_PX = 56
/** How far beyond the screen rows are already drawn. */
const MARGIN = '400px 0px'

const wanted = new WeakMap<Element, () => void>()
let observer: IntersectionObserver | undefined

function watch(element: Element, draw: () => void): () => void {
  observer ??= new IntersectionObserver(
    entries => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue
        const draw = wanted.get(entry.target)
        wanted.delete(entry.target)
        observer?.unobserve(entry.target)
        draw?.()
      }
    },
    { rootMargin: MARGIN }
  )
  wanted.set(element, draw)
  observer.observe(element)
  return () => {
    wanted.delete(element)
    observer?.unobserve(element)
  }
}

export function DeferredRow({ children }: { children: ReactNode }) {
  const [drawn, setDrawn] = useState(typeof IntersectionObserver === 'undefined')
  const space = useRef<HTMLDivElement>(null)
  const toFocus = useRef(false)
  const holder = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const element = space.current
    if (drawn || !element) return
    return watch(element, () => setDrawn(true))
  }, [drawn])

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
        ref={space}
        role="row"
        aria-label="Monitor"
        tabIndex={0}
        style={{ height: ROW_HEIGHT_PX }}
        onFocus={() => {
          toFocus.current = true
          setDrawn(true)
        }}
      />
    )
  }
  return <div ref={holder} className="contents">{children}</div>
}
