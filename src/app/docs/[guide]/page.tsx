import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { GUIDES, readGuide } from '@/lib/docs/guides'
import { GuideBody } from '../guide-body'
import { OnThisPage } from '../on-this-page'

export const dynamicParams = false

export function generateStaticParams() {
  return GUIDES.map(guide => ({ guide: guide.slug }))
}

export async function generateMetadata({ params }: PageProps<'/docs/[guide]'>): Promise<Metadata> {
  const guide = await readGuide((await params).guide)
  return { title: guide ? `${(await guide).title} — ClearPing documentation` : 'Documentation — ClearPing' }
}

export default async function GuidePage({ params }: PageProps<'/docs/[guide]'>) {
  const pending = readGuide((await params).guide)
  if (!pending) notFound()
  const guide = await pending

  return (
    <div className="flex gap-10">
      <article className="min-w-0 max-w-3xl flex-1">
        <h1 className="font-display text-2xl font-medium tracking-tight text-foreground md:text-3xl">{guide.title}</h1>
        <OnThisPage headings={guide.headings} className="mt-5 xl:hidden" collapsible />
        <GuideBody guide={guide} />
      </article>
      <OnThisPage headings={guide.headings} className="hidden w-56 shrink-0 xl:sticky xl:top-[calc(3.5rem+var(--safe-top)+1.5rem)] xl:block xl:max-h-[calc(100dvh-3.5rem-var(--safe-top)-3rem)] xl:self-start xl:overflow-y-auto" />
    </div>
  )
}
