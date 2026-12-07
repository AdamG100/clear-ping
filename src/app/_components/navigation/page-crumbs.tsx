'use client'

import { ChevronLeft } from 'lucide-react'
import { Breadcrumb } from '@/components/arc/breadcrumb/breadcrumb'
import { Button } from '@/components/arc/button/button'
import { parentCrumb, type Crumb, type Place } from '@/lib/navigation/crumbs'
import { useMask } from '../privacy/use-privacy'

/** The most a crumb shows of its name: the rest is on hover. */
const LONGEST_CRUMB = 28

const shorten = (label: string) => (label.length > LONGEST_CRUMB ? `${label.slice(0, LONGEST_CRUMB - 1)}…` : label)

interface PageCrumbsProps {
  crumbs: Crumb[]
  onGo: (place: Place) => void
}

const ICON = { size: 16, strokeWidth: 1.75, 'aria-hidden': true } as const

/**
 * Where the page on show sits, above it: each crumb but the last leads back
 * up. On a phone there is no room for the whole trail, so it is a way back to
 * the parent and the page.
 */
export function PageCrumbs({ crumbs, onGo }: PageCrumbsProps) {
  const mask = useMask()
  if (crumbs.length === 0) return null

  const labelOf = (crumb: Crumb) => mask.text(crumb.label)
  const items = crumbs.map(crumb => {
    const label = labelOf(crumb)
    const short = shorten(label)
    return {
      label: short,
      title: short === label ? undefined : label,
      onClick: crumb.to ? () => onGo(crumb.to!) : undefined,
    }
  })
  const parent = parentCrumb(crumbs)
  const current = crumbs[crumbs.length - 1]

  return (
    <div className="mx-auto flex w-full max-w-[160rem] items-center justify-between gap-3 px-4 pt-3 @2xl/main:px-6 @2xl/main:pt-4">
      <div className="min-w-0">
        <div className="hidden @2xl/main:block">
          <Breadcrumb items={items} />
        </div>
        <nav aria-label="Breadcrumb" className="flex min-w-0 items-center gap-1 @2xl/main:hidden">
          {parent?.to && (
            <Button type="button" variant="ghost" size="sm" onClick={() => onGo(parent.to!)}>
              <ChevronLeft {...ICON} />
              {shorten(labelOf(parent))}
            </Button>
          )}
          <span aria-current="page" className="min-w-0 truncate text-sm font-medium text-foreground">
            {shorten(labelOf(current))}
          </span>
        </nav>
      </div>
    </div>
  )
}

