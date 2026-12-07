'use client'

import { ChevronLeft, ChevronRight } from 'lucide-react'
import { Breadcrumb } from '@/components/arc/breadcrumb/breadcrumb'
import { Button } from '@/components/arc/button/button'
import { Tooltip } from '@/components/arc/tooltip/tooltip'
import { parentCrumb, type Crumb, type Place } from '@/lib/navigation/crumbs'
import { useMask } from '../privacy/use-privacy'

/** The most a crumb shows of its name: the rest is on hover. */
const LONGEST_CRUMB = 28

const shorten = (label: string) => (label.length > LONGEST_CRUMB ? `${label.slice(0, LONGEST_CRUMB - 1)}…` : label)

/** A monitor either side of the one on screen, for the buttons beside the crumbs. */
export interface Neighbour {
  name: string
  open: () => void
}

interface PageCrumbsProps {
  crumbs: Crumb[]
  onGo: (place: Place) => void
  previous?: Neighbour | null
  next?: Neighbour | null
  /** Set on a monitor's page, where the buttons are shown (disabled at either end). */
  stepping?: boolean
}

const ICON = { size: 16, strokeWidth: 1.75, 'aria-hidden': true } as const

/**
 * Where the page on show sits, above it: each crumb but the last leads back
 * up. On a phone there is no room for the whole trail, so it is a way back to
 * the parent and the page.
 */
export function PageCrumbs({ crumbs, onGo, previous, next, stepping = false }: PageCrumbsProps) {
  const mask = useMask()
  // A trail of one is the page's own title again: nothing to lead back up to.
  if (crumbs.length < 2 && !stepping) return null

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
      {stepping && (
        <div className="flex shrink-0 items-center gap-1">
          <Step label="Previous monitor" shortcut="[" neighbour={previous} icon={<ChevronLeft {...ICON} />} />
          <Step label="Next monitor" shortcut="]" neighbour={next} icon={<ChevronRight {...ICON} />} />
        </div>
      )}
    </div>
  )
}

function Step({ label, shortcut, neighbour, icon }: { label: string; shortcut: string; neighbour?: Neighbour | null; icon: React.ReactNode }) {
  const mask = useMask()
  const button = (
    <Button type="button" variant="ghost" size="sm" disabled={!neighbour} onClick={neighbour?.open} aria-label={neighbour ? `${label}: ${mask.text(neighbour.name)}` : label} aria-keyshortcuts={shortcut}>
      {icon}
    </Button>
  )
  // A disabled button takes no pointer, so what it would say sits on a span around it.
  return <Tooltip content={neighbour ? `${label}: ${mask.text(neighbour.name)} (${shortcut})` : `${label}: this is the ${shortcut === '[' ? 'first' : 'last'}`}><span className="flex">{button}</span></Tooltip>
}
