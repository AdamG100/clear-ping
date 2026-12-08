import { readdirSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { docLink } from './links'

const guides = new Set(['monitors', 'alerting', 'running'])

describe('docLink', () => {
  it('turns a link to another guide into its page', () => {
    expect(docLink('monitors.md#groups', guides)).toEqual({ kind: 'internal', href: '/docs/monitors#groups' })
    expect(docLink('./alerting.md', guides)).toEqual({ kind: 'internal', href: '/docs/alerting' })
  })

  it('leaves a place on the same page where it is', () => {
    expect(docLink('#groups', guides)).toEqual({ kind: 'internal', href: '#groups' })
  })

  it('serves a screenshot from /docs/screenshots', () => {
    expect(docLink('screenshots/overview.jpg', guides)).toEqual({ kind: 'internal', href: '/docs/screenshots/overview.jpg' })
  })

  it('opens the web, and the repository, elsewhere', () => {
    expect(docLink('https://example.net/a', guides)).toEqual({ kind: 'external', href: 'https://example.net/a' })
    expect(docLink('../compose.example.yaml', guides)).toEqual({
      kind: 'external',
      href: 'https://github.com/AdamG100/clear-ping/blob/main/compose.example.yaml',
    })
    expect(docLink('structure.md', guides)).toEqual({
      kind: 'external',
      href: 'https://github.com/AdamG100/clear-ping/blob/main/docs/structure.md',
    })
  })

  it('drops an address that is not the web or the guides', () => {
    expect(docLink('javascript:alert(1)', guides)).toBeNull()
    expect(docLink('//example.net/x', guides)).toBeNull()
    expect(docLink('../../outside.md', guides)).toBeNull()
  })
})

describe('the guides', () => {
  it('never use a file name as the words of a link', () => {
    const files = readdirSync('docs').filter(name => name.endsWith('.md') && name !== 'structure.md')
    const found: string[] = []
    for (const file of files) {
      const source = readFileSync(`docs/${file}`, 'utf8').replace(/^(`{3,}|~{3,})[^\n]*\n[\s\S]*?^\1[ \t]*$/gm, '')
      for (const [, text] of source.matchAll(/(?<!!)\[([^\]\n]*)\]\([^)\s]+\)/g)) {
        if (/\.md$/i.test(text)) found.push(`${file}: [${text}]`)
      }
    }
    expect(found).toEqual([])
  })
})
