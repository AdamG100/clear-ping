import Link from 'next/link'
import { Children, isValidElement, type ComponentProps, type ReactElement, type ReactNode } from 'react'
import Markdown, { type Components } from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { CodeBlock } from '@/components/arc/code-block/code-block'
import { GuideAlert } from './guide-alert'
import { isAlertKind, remarkAlerts } from '@/lib/docs/alerts'
import { docLink } from '@/lib/docs/links'
import { GUIDE_SLUGS, type Guide } from '@/lib/docs/guides'
import { cn } from '@/lib/utils'

/**
 * A guide's Markdown, drawn as React elements. Nothing in it is passed to the
 * page as HTML: react-markdown builds elements from the Markdown, raw HTML in
 * a guide is left out (`skipHtml`), and an address is only let through if it
 * goes to the web, a guide, a screenshot or a place on the page.
 */

type Tag = 'h2' | 'h3' | 'h4' | 'h5' | 'h6'

const HEADING_STYLE: Record<Tag, string> = {
  h2: 'mt-10 border-t border-border pt-8 font-display text-xl font-medium tracking-tight @2xl:text-2xl',
  h3: 'mt-8 text-lg font-medium tracking-tight',
  h4: 'mt-6 text-base font-medium',
  h5: 'mt-5 text-sm font-medium',
  h6: 'mt-5 text-sm font-medium',
}

function textOf(node: ReactNode): string {
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  if (Array.isArray(node)) return node.map(textOf).join('')
  if (isValidElement<{ children?: ReactNode }>(node)) return textOf(node.props.children)
  return ''
}

/** What a fence is written in: the word after its backticks. */
function languageOf(className: string | undefined): string {
  return /language-([\w-]+)/.exec(className ?? '')?.[1] ?? 'text'
}

function componentsFor(guide: Guide): Components {
  // A heading is found by the line it is on, which is where the outline made its anchor.
  const anchors = new Map(guide.headings.map(heading => [heading.line, heading.id]))

  const heading = (Tag: Tag): Components['h2'] =>
    function Heading({ node, children }) {
      const id = anchors.get(node?.position?.start.line ?? 0)
      return (
        <Tag id={id} className={cn('group scroll-mt-20 text-foreground', HEADING_STYLE[Tag])}>
          {children}
          {id && (
            <a href={`#${id}`} className="ml-2 text-faint no-underline opacity-0 transition-opacity group-hover:opacity-100 focus-visible:opacity-100" aria-label="Link to this section">
              #
            </a>
          )}
        </Tag>
      )
    }

  return {
    h1: () => null,
    h2: heading('h2'),
    h3: heading('h3'),
    h4: heading('h4'),
    h5: heading('h5'),
    h6: heading('h6'),
    p: ({ children }) => <p className="my-4 leading-relaxed">{children}</p>,
    a: ({ href, children }) => {
      const link = docLink(href ?? '', GUIDE_SLUGS)
      if (!link) return <>{children}</>
      const style = 'text-foreground underline decoration-border-strong underline-offset-2 hover:decoration-foreground'
      return link.kind === 'external' ? (
        <a href={link.href} target="_blank" rel="noreferrer" className={style}>
          {children}
        </a>
      ) : link.href.startsWith('/') ? (
        <Link href={link.href} className={style}>
          {children}
        </Link>
      ) : (
        <a href={link.href} className={style}>
          {children}
        </a>
      )
    },
    img: ({ src, alt }) => {
      const link = typeof src === 'string' ? docLink(src, GUIDE_SLUGS) : null
      if (!link || link.kind !== 'internal') return null
      // eslint-disable-next-line @next/next/no-img-element -- next/image is off here (next.config.ts)
      return <img src={link.href} alt={alt ?? ''} loading="lazy" className="my-5 h-auto max-w-full rounded-xl border border-border" />
    },
    ul: ({ children }) => <ul className="my-4 list-disc space-y-1.5 pl-6 marker:text-faint">{children}</ul>,
    ol: ({ children }) => <ol className="my-4 list-decimal space-y-1.5 pl-6 marker:text-faint">{children}</ol>,
    li: ({ children }) => <li className="leading-relaxed [&>ol]:my-2 [&>p]:my-2 [&>ul]:my-2">{children}</li>,
    blockquote: ({ node, children }) => {
      const kind = node?.properties?.dataAlert
      if (isAlertKind(kind)) return <GuideAlert kind={kind}>{children}</GuideAlert>
      return <blockquote className="my-4 border-l-2 border-border-strong pl-4 text-muted-foreground [&>p]:my-2">{children}</blockquote>
    },
    hr: () => <hr className="my-8 border-border" />,
    strong: ({ children }) => <strong className="font-medium text-foreground">{children}</strong>,
    table: ({ children }) => (
      <div className="my-5 max-w-full overflow-x-auto rounded-xl border border-border" tabIndex={0} role="region" aria-label="Table">
        <table className="w-full border-collapse text-left text-sm">{children}</table>
      </div>
    ),
    thead: ({ children }) => <thead className="bg-muted/60">{children}</thead>,
    th: ({ children }) => <th className="border-b border-border px-3 py-2 align-bottom font-medium text-foreground">{children}</th>,
    td: ({ children }) => <td className="border-t border-border px-3 py-2 align-top">{children}</td>,
    code: ({ className, children }) => (
      <code className={cn('rounded bg-muted px-1 py-0.5 font-mono text-[0.85em] text-foreground', className)}>{children}</code>
    ),
    pre: ({ children }) => {
      const code = Children.toArray(children).find((child): child is ReactElement<ComponentProps<'code'>> => isValidElement(child))
      return (
        <div className="my-5 max-w-full">
          <CodeBlock code={textOf(code?.props.children).replace(/\n$/, '')} language={languageOf(code?.props.className)} />
        </div>
      )
    },
  }
}

export function GuideBody({ guide }: { guide: Guide }) {
  return (
    <div className="text-[0.95rem] text-muted-foreground @container">
      <Markdown remarkPlugins={[remarkGfm, remarkAlerts]} skipHtml components={componentsFor(guide)}>
        {guide.source}
      </Markdown>
    </div>
  )
}
