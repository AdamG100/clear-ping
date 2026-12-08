import { ChevronDown } from 'lucide-react'
import type { Heading } from '@/lib/docs/outline'
import { cn } from '@/lib/utils'

/** The headings of a guide, each a link to its place on the page. Level 2 and 3 only: deeper ones are detail. */
export function OnThisPage({ headings, className, collapsible = false }: { headings: Heading[]; className?: string; collapsible?: boolean }) {
  const shown = headings.filter(heading => heading.level <= 3)
  if (shown.length < 2) return null

  const list = (
    <ul className="space-y-1 text-sm">
      {shown.map(heading => (
        <li key={heading.id}>
          <a
            href={`#${heading.id}`}
            className={cn('block rounded-md py-0.5 text-muted-foreground no-underline hover:text-foreground', heading.level === 3 ? 'pl-4 text-[0.8125rem]' : 'pl-1')}
          >
            {heading.text}
          </a>
        </li>
      ))}
    </ul>
  )

  return collapsible ? (
    <details className={cn('group rounded-xl border border-border bg-card px-3 py-2', className)}>
      <summary className="flex cursor-pointer list-none items-center justify-between text-sm font-medium text-foreground [&::-webkit-details-marker]:hidden">
        On this page
        <ChevronDown size={16} strokeWidth={1.75} aria-hidden className="transition-transform group-open:rotate-180" />
      </summary>
      <nav aria-label="On this page" className="mt-2 pb-1">{list}</nav>
    </details>
  ) : (
    <nav aria-label="On this page" className={className}>
      <h2 className="mb-2 text-xs font-medium text-faint">On this page</h2>
      {list}
    </nav>
  )
}
