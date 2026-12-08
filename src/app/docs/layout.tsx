import type { Metadata } from 'next'
import { readGuides, SECTIONS, guideSummary } from '@/lib/docs/guides'
import { DocsHeader } from './docs-header'
import { DocsNav, type NavSection } from './docs-nav'

export const metadata: Metadata = { title: 'Documentation — ClearPing' }

/**
 * The guides, inside ClearPing and open to anyone who can reach it (see
 * routeKind): a bar across the top, the list of guides, and the page.
 */
export default async function DocsLayout({ children }: { children: React.ReactNode }) {
  const guides = new Map((await readGuides()).map(guide => [guide.slug, guideSummary(guide)]))
  const sections: NavSection[] = SECTIONS.map(section => ({
    title: section.title,
    guides: section.guides.map(entry => guides.get(entry.slug)!),
  }))

  return (
    <div className="min-h-dvh bg-background text-foreground">
      <DocsHeader />
      <div className="mx-auto flex w-full max-w-[90rem] flex-col gap-6 px-4 pt-6 pb-16 pr-[max(1rem,var(--safe-right))] pl-[max(1rem,var(--safe-left))] lg:flex-row lg:gap-10">
        <DocsNav sections={sections} />
        <main className="min-w-0 flex-1">{children}</main>
      </div>
    </div>
  )
}
