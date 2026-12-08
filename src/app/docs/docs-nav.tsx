'use client'

import { useMemo, useState } from 'react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { BookOpen, ChevronDown } from 'lucide-react'
import { SearchField } from '@/components/arc/search-field/search-field'
import { SearchResults } from '@/components/search-results'
import { cn } from '@/lib/utils'

export interface NavGuide {
  slug: string
  title: string
  headings: { level: number; text: string; id: string }[]
}

export interface NavSection {
  title: string
  guides: NavGuide[]
}

/** The guides that have something the search matches: their title, or some of their headings. */
export function filterGuides(sections: NavSection[], query: string): NavSection[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  if (words.length === 0) return sections
  const matches = (text: string) => words.every(word => text.toLowerCase().includes(word))

  return sections
    .map(section => ({
      title: section.title,
      guides: section.guides
        .map(guide => {
          const titled = matches(guide.title)
          // Words may be split between a guide's title and a heading in it.
          const headings = guide.headings.filter(heading => matches(heading.text) || matches(`${guide.title} ${heading.text}`))
          return titled || headings.length > 0 ? { ...guide, headings: titled && headings.length === 0 ? [] : headings } : null
        })
        .filter((guide): guide is NavGuide => guide !== null),
    }))
    .filter(section => section.guides.length > 0)
}

/**
 * The list of guides, with a box that narrows it to the guides and the
 * headings that match. On a phone it folds away behind a button until it is
 * wanted; from `lg` up it is a column beside the page.
 */
export function DocsNav({ sections }: { sections: NavSection[] }) {
  const pathname = usePathname()
  const [query, setQuery] = useState('')
  // The page the list was opened on: going to another guide puts it away again.
  const [openOn, setOpenOn] = useState<string | null>(null)
  const open = openOn === pathname
  const shown = useMemo(() => filterGuides(sections, query), [sections, query])
  const searching = query.trim() !== ''

  return (
    <nav aria-label="Guides" className="lg:sticky lg:top-[calc(3.5rem+var(--safe-top)+1.5rem)] lg:max-h-[calc(100dvh-3.5rem-var(--safe-top)-3rem)] lg:w-64 lg:shrink-0 lg:overflow-y-auto lg:pr-2">
      <button
        type="button"
        onClick={() => setOpenOn(open ? null : pathname)}
        aria-expanded={open}
        aria-controls="docs-guides"
        className="flex w-full items-center justify-between gap-2 rounded-xl border border-border bg-card px-3 py-2.5 text-sm font-medium text-foreground lg:hidden"
      >
        <span className="flex items-center gap-2">
          <BookOpen size={16} strokeWidth={1.75} aria-hidden />
          Guides
        </span>
        <ChevronDown size={16} strokeWidth={1.75} aria-hidden className={cn('transition-transform', open && 'rotate-180')} />
      </button>

      <div id="docs-guides" className={cn('mt-3 space-y-4 lg:mt-0 lg:block', open ? 'block' : 'hidden')}>
        <SearchField label="Search the guides" value={query} onValueChange={setQuery} placeholder="Search the guides" />
        <SearchResults query={query}>
          {shown.length === 0 ? (
            <p className="px-1 text-sm text-muted-foreground">Nothing in the guides matches that.</p>
          ) : (
            <div className="space-y-5">
              {shown.map(section => (
                <div key={section.title}>
                  <h2 className="mb-1.5 px-2 text-xs font-medium text-faint">{section.title}</h2>
                  <ul className="space-y-0.5">
                    {section.guides.map(guide => {
                      const current = pathname === `/docs/${guide.slug}`
                      return (
                        <li key={guide.slug}>
                          <Link
                            href={`/docs/${guide.slug}`}
                            aria-current={current ? 'page' : undefined}
                            className={cn(
                              'block rounded-lg px-2 py-1.5 text-sm no-underline hover:bg-muted',
                              current ? 'bg-muted font-medium text-foreground' : 'text-muted-foreground'
                            )}
                          >
                            {guide.title}
                          </Link>
                          {searching && guide.headings.length > 0 && (
                            <ul className="mt-0.5 mb-1 ml-3 space-y-0.5 border-l border-border pl-2">
                              {guide.headings.slice(0, 8).map(heading => (
                                <li key={heading.id}>
                                  <Link href={`/docs/${guide.slug}#${heading.id}`} className="block rounded-md px-2 py-1 text-xs text-muted-foreground no-underline hover:bg-muted hover:text-foreground">
                                    {heading.text}
                                  </Link>
                                </li>
                              ))}
                            </ul>
                          )}
                        </li>
                      )
                    })}
                  </ul>
                </div>
              ))}
            </div>
          )}
        </SearchResults>
      </div>
    </nav>
  )
}
