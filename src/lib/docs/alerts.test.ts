import { describe, expect, it } from 'vitest'
import { unified } from 'unified'
import remarkParse from 'remark-parse'
import remarkGfm from 'remark-gfm'
import remarkRehype from 'remark-rehype'
import type { Element, Root } from 'hast'
import { remarkAlerts } from '@/lib/docs/alerts'

function quotes(markdown: string): Element[] {
  const processor = unified().use(remarkParse).use(remarkGfm).use(remarkAlerts).use(remarkRehype)
  const tree = processor.runSync(processor.parse(markdown)) as Root
  const found: Element[] = []
  const walk = (node: Root | Element) => {
    for (const child of node.children) {
      if (child.type !== 'element') continue
      if (child.tagName === 'blockquote') found.push(child)
      walk(child)
    }
  }
  walk(tree)
  return found
}

const text = (node: Element): string =>
  node.children.map(child => (child.type === 'text' ? child.value : child.type === 'element' ? text(child) : '')).join('')

describe('remarkAlerts', () => {
  it.each(['NOTE', 'TIP', 'IMPORTANT', 'WARNING', 'CAUTION'])('reads %s', kind => {
    const [quote] = quotes(`> [!${kind}]\n> Body text.`)
    expect(quote.properties['dataAlert']).toBe(kind.toLowerCase())
    expect(text(quote)).toContain('Body text.')
    expect(text(quote)).not.toContain('[!')
  })

  it('ignores the case of the marker', () => {
    expect(quotes('> [!warning]\n> Careful.')[0].properties['dataAlert']).toBe('warning')
  })

  it('keeps links, code and lists in the body', () => {
    const [quote] = quotes('> [!TIP]\n> Use `x` and [a link](https://example.net).\n>\n> - one\n> - two')
    expect(quote.properties['dataAlert']).toBe('tip')
    const html = JSON.stringify(quote)
    expect(html).toContain('"tagName":"code"')
    expect(html).toContain('"tagName":"a"')
    expect(html).toContain('"tagName":"li"')
  })

  it('takes a marker on its own line followed by a blank-quoted body', () => {
    const [quote] = quotes('> [!NOTE]\n>\n> Later.')
    expect(quote.properties['dataAlert']).toBe('note')
    expect(text(quote)).toContain('Later.')
  })

  it('leaves an ordinary blockquote alone', () => {
    const [quote] = quotes('> Just a quote.')
    expect(quote.properties['dataAlert']).toBeUndefined()
    expect(text(quote)).toContain('Just a quote.')
  })

  it('leaves an unknown kind or a marker mid-sentence alone', () => {
    expect(quotes('> [!DANGER]\n> x')[0].properties['dataAlert']).toBeUndefined()
    expect(quotes('> See [!NOTE] here')[0].properties['dataAlert']).toBeUndefined()
  })

  it('finds a quote inside a list', () => {
    expect(quotes('- item\n\n  > [!CAUTION]\n  > Deep.')[0].properties['dataAlert']).toBe('caution')
  })
})
