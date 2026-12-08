import { describe, expect, it } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { GuideBody } from './guide-body'
import { readGuides, type Guide } from '@/lib/docs/guides'

function render(source: string): string {
  const guide: Guide = { slug: 'api', about: '', title: 'Test', source, headings: [] }
  return renderToStaticMarkup(<GuideBody guide={guide} />)
}

describe('GuideBody alerts', () => {
  it('draws a NOTE as an info alert with its Markdown', () => {
    const html = render('> [!NOTE]\n> Read the [other guide](monitors.md) and `code`.')
    expect(html).toContain('role="status"')
    expect(html).toContain('>Note<')
    expect(html).toContain('<code')
    expect(html).toContain('href="/docs/monitors"')
    expect(html).not.toContain('[!NOTE]')
    expect(html).not.toContain('<blockquote')
  })

  it('draws a WARNING as an alert with a list', () => {
    const html = render('> [!WARNING]\n> This loses data:\n>\n> - one\n> - two')
    expect(html).toContain('>Warning<')
    expect(html).toContain('This loses data:')
    expect(html).toContain('<li')
    expect(html).not.toContain('<blockquote')
  })

  it('draws CAUTION as an alert that is announced at once', () => {
    expect(render('> [!CAUTION]\n> Careful.')).toContain('role="alert"')
  })

  it('leaves an ordinary quote a blockquote', () => {
    const html = render('> Just a quote.')
    expect(html).toContain('<blockquote')
    expect(html).not.toContain('role="status"')
  })

  it('leaves no alert marker showing in any guide', async () => {
    for (const guide of await readGuides()) {
      const html = renderToStaticMarkup(<GuideBody guide={guide} />)
      expect(html, guide.slug).not.toMatch(/\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\]/i)
    }
  })
})
