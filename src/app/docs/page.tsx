import type { Metadata } from 'next'
import Link from 'next/link'
import { ArrowUpRight } from 'lucide-react'
import { readGuide, SECTIONS } from '@/lib/docs/guides'

export const metadata: Metadata = { title: 'Documentation — ClearPing' }

/** Every guide, by what it is for. */
export default async function DocsIndex() {
  const titles = new Map<string, string>()
  for (const section of SECTIONS) {
    for (const entry of section.guides) titles.set(entry.slug, (await readGuide(entry.slug)!).title)
  }

  return (
    <div className="max-w-4xl">
      <h1 className="font-display text-2xl font-medium tracking-tight text-foreground md:text-3xl">Documentation</h1>
      <p className="mt-2 max-w-2xl leading-relaxed text-muted-foreground">
        How to run ClearPing and what each part of it does. These guides are part of this install, so they match the version you are running.
      </p>

      <div className="mt-8 space-y-8">
        {SECTIONS.map(section => (
          <section key={section.title} aria-labelledby={`section-${section.title}`}>
            <h2 id={`section-${section.title}`} className="mb-3 text-sm font-medium text-faint">{section.title}</h2>
            <ul className="grid gap-3 sm:grid-cols-2">
              {section.guides.map(entry => (
                <li key={entry.slug}>
                  <Link
                    href={`/docs/${entry.slug}`}
                    className="group flex h-full flex-col gap-1 rounded-2xl border border-border bg-card p-4 no-underline transition-colors hover:border-border-strong hover:bg-muted/50"
                  >
                    <span className="flex items-center justify-between gap-2 font-medium text-foreground">
                      {titles.get(entry.slug)}
                      <ArrowUpRight size={16} strokeWidth={1.75} aria-hidden className="shrink-0 text-faint transition-colors group-hover:text-foreground" />
                    </span>
                    <span className="text-sm leading-relaxed text-muted-foreground">{entry.about}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>

      <p className="mt-10 text-sm text-muted-foreground">
        Something missing or wrong? The guides are on{' '}
        <a href="https://github.com/AdamG100/clear-ping/tree/main/docs" target="_blank" rel="noreferrer" className="text-foreground underline underline-offset-2">
          GitHub
        </a>
        .
      </p>
    </div>
  )
}
