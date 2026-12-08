import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { GUIDE_SLUGS, GUIDES, readGuides } from './guides'
import { docLink } from './links'
import { headingsOf } from './outline'

/** The guides' own text: without what is in a code fence, where a `[x](y)` is an example. */
function prose(source: string): string {
  return source.replace(/^(`{3,}|~{3,})[^\n]*\n[\s\S]*?^\1[ \t]*$/gm, '')
}

const LINK = /!?\[[^\]]*\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g

describe('the guides', () => {
  it('are every file in docs/ but structure.md, which is for changing the code', () => {
    const files = readdirSync('docs').filter(name => name.endsWith('.md') && name !== 'structure.md').map(name => name.slice(0, -3))
    expect([...GUIDE_SLUGS].sort()).toEqual(files.sort())
    expect(GUIDES.length).toBe(GUIDE_SLUGS.size)
  })

  it('each have a title and a heading to find things by', async () => {
    for (const guide of await readGuides()) {
      expect(guide.title, guide.slug).not.toBe(guide.slug)
      expect(guide.about, guide.slug).not.toBe('')
    }
  })

  it('link to places that exist: a guide and its heading, a screenshot, a file in the repository', async () => {
    const guides = await readGuides()
    const anchors = new Map(guides.map(guide => [guide.slug, new Set(headingsOf(guide.source).map(heading => heading.id))]))
    const broken: string[] = []

    for (const guide of guides) {
      for (const [, target] of prose(guide.source).matchAll(LINK)) {
        const link = docLink(target, GUIDE_SLUGS)
        if (!link) {
          broken.push(`${guide.slug}: ${target} goes nowhere`)
        } else if (link.kind === 'internal') {
          const [path, fragment] = link.href.split('#')
          const page = path === '' ? guide.slug : /^\/docs\/([^/]+)$/.exec(path)?.[1]
          if (page && fragment && !anchors.get(page)?.has(fragment)) broken.push(`${guide.slug}: ${target} has no such heading`)
          if (path.startsWith('/docs/screenshots/') && !existsSync(path.slice(1))) broken.push(`${guide.slug}: ${target} is not a file`)
        } else if (link.href.startsWith('https://github.com/AdamG100/clear-ping/blob/main/')) {
          const file = link.href.slice('https://github.com/AdamG100/clear-ping/blob/main/'.length).split('#')[0]
          if (!existsSync(file)) broken.push(`${guide.slug}: ${target} is not a file in the repository`)
        }
      }
    }
    expect(broken).toEqual([])
  })

  it('show only pictures that are in docs/screenshots', () => {
    for (const guide of GUIDES) {
      for (const [, src] of readFileSync(`docs/${guide.slug}.md`, 'utf8').matchAll(/!\[[^\]]*\]\(([^)\s]+)\)/g)) {
        expect(existsSync(`docs/${src}`), `${guide.slug}: ${src}`).toBe(true)
      }
    }
  })
})
