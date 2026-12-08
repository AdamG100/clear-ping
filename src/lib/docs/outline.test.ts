import { describe, expect, it } from 'vitest'
import { headingsOf } from './outline'

describe('headingsOf', () => {
  it('makes anchors the way GitHub does, numbering a heading that comes twice', () => {
    const found = headingsOf('# Title\n\n## Groups\n\n### API\n\n## API\n\n### API\n')
    expect(found.map(heading => heading.id)).toEqual(['title', 'groups', 'api', 'api-1', 'api-2'])
    expect(found.map(heading => heading.level)).toEqual([1, 2, 3, 2, 3])
  })

  it('says where each is, by line', () => {
    expect(headingsOf('# One\n\ntext\n\n## Two').map(heading => heading.line)).toEqual([1, 5])
  })

  it('reads the words of a heading, not its Markdown', () => {
    expect(headingsOf('## A `code` and [a link](x.md) **here**')[0]).toMatchObject({ text: 'A code and a link here', id: 'a-code-and-a-link-here' })
    expect(headingsOf("## A monitor's page")[0].id).toBe('a-monitors-page')
  })

  it('skips what is inside a code fence', () => {
    const found = headingsOf('## Real\n\n```bash\n# a comment\n```\n\n~~~\n## also not\n~~~\n\n## After\n')
    expect(found.map(heading => heading.text)).toEqual(['Real', 'After'])
  })
})
