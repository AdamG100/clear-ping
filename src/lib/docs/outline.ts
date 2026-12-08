/**
 * A guide's headings, and the anchor each one is linked by. Pure: the browser
 * runs it, for the guide list's search.
 *
 * Anchors are made the way GitHub makes them (github-slugger), because the
 * guides link to each other that way (`monitors.md#groups`), and a heading
 * that comes twice gets `-1`, `-2` after it. The page draws its headings from
 * this same list, by line, so a link and the heading it points at cannot part.
 */

import GithubSlugger from 'github-slugger'

export interface Heading {
  level: number
  text: string
  /** The anchor: `monitors#groups` takes you to the heading whose id is `groups`. */
  id: string
  /** The line of the guide it is on, which is how the page finds it again. */
  line: number
}

/** A heading's words without the Markdown around them. */
export function plainText(markdown: string): string {
  return markdown
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/`([^`]*)`/g, '$1')
    .replace(/[*~]+/g, '')
    .replace(/<[^>]+>/g, '')
    .replace(/\s+#+\s*$/, '')
    .trim()
}

/** Every heading outside a code fence, in order. */
export function headingsOf(markdown: string): Heading[] {
  const slugger = new GithubSlugger()
  const found: Heading[] = []
  let fence: string | null = null

  markdown.split(/\r?\n/).forEach((line, index) => {
    const opens = /^\s*(`{3,}|~{3,})/.exec(line)
    if (opens) {
      if (!fence) fence = opens[1]
      else if (opens[1][0] === fence[0] && opens[1].length >= fence.length) fence = null
      return
    }
    if (fence) return
    const heading = /^(#{1,6})\s+(.+?)\s*$/.exec(line)
    if (!heading) return
    const text = plainText(heading[2])
    found.push({ level: heading[1].length, text, id: slugger.slug(text), line: index + 1 })
  })
  return found
}
