/**
 * The user guides, which are the Markdown files in `docs/`: which there are,
 * in what order, and each one's title and headings.
 *
 * The files are written for GitHub as well as for ClearPing's own /docs, and
 * the image ships them (next.config.ts). `structure.md` is for people changing
 * the code and is not a guide. A new guide needs a line in `GUIDES`.
 */

import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { headingsOf, type Heading } from './outline'

export interface GuideEntry {
  /** The file's name without `.md`, and the address `/docs/<slug>`. */
  slug: string
  /** What it is about, for the index. */
  about: string
}

/** A group of guides on the index. */
export interface GuideSection {
  title: string
  guides: GuideEntry[]
}

export const SECTIONS: GuideSection[] = [
  {
    title: 'Start here',
    guides: [
      { slug: 'introduction', about: 'Its features, and what it looks like' },
      { slug: 'overview', about: 'The Overview, and how it tells where a fault lay' },
      { slug: 'getting-around', about: 'The sidebar, the quick switcher, keyboard shortcuts and Settings' },
      { slug: 'monitors', about: "Adding one, a monitor's page, pausing, deleting, and sharing them with another ClearPing" },
    ],
  },
  {
    title: 'Measuring',
    guides: [
      { slug: 'automatic-probing', about: 'What each kind of check measures, groups, comparisons and traceroute' },
      { slug: 'probe-agents', about: 'Measuring from other machines, over a tailnet or the internet' },
      { slug: 'blacklists', about: 'Whether your mail addresses and domains are on spam blocklists, and Microsoft SNDS' },
      { slug: 'game-server-ping', about: "A game's regions pinged from every probe" },
      { slug: 'bgp-monitoring', about: 'Watching your prefixes in BGP' },
    ],
  },
  {
    title: 'Alerts and assistants',
    guides: [
      { slug: 'alerting', about: 'Alerts, and sending them with Apprise' },
      { slug: 'mcp', about: 'Connecting an AI assistant, and the report for an ISP' },
    ],
  },
  {
    title: 'Running ClearPing',
    guides: [
      { slug: 'running', about: 'Docker, installing it as an app, maintenance, versions and upgrading' },
      { slug: 'database', about: 'PostgreSQL, using your own server, moving from SQLite, how long readings are kept, and backups' },
      { slug: 'configuration', about: 'Every setting you can pass it' },
      { slug: 'reverse-proxy', about: 'HTTPS with Caddy, nginx, Traefik, Cloudflare Tunnel or Tailscale' },
      { slug: 'security', about: 'Sign-in, roles, single sign-on, keys and the activity record' },
    ],
  },
  { title: 'Reference', guides: [{ slug: 'api', about: 'The HTTP API' }] },
]

export const GUIDES: GuideEntry[] = SECTIONS.flatMap(section => section.guides)

export const GUIDE_SLUGS: ReadonlySet<string> = new Set(GUIDES.map(guide => guide.slug))

export interface Guide extends GuideEntry {
  title: string
  source: string
  /** Every heading but the title. */
  headings: Heading[]
}

const cache = new Map<string, Promise<Guide>>()

/** A guide read from `docs/`. Kept after the first read: the files only change with a new image. */
export function readGuide(slug: string): Promise<Guide> | null {
  const entry = GUIDES.find(guide => guide.slug === slug)
  if (!entry) return null
  let guide = cache.get(slug)
  if (!guide) {
    // The comment keeps the bundler from reading this as a file to trace.
    const file = path.join(/* turbopackIgnore: true */ process.cwd(), 'docs', `${entry.slug}.md`)
    guide = readFile(file, 'utf8').then(source => {
      const all = headingsOf(source)
      const title = all.find(heading => heading.level === 1)?.text ?? entry.slug
      return { ...entry, title, source, headings: all.filter(heading => heading.level > 1) }
    })
    guide.catch(() => cache.delete(slug))
    cache.set(slug, guide)
  }
  return guide
}

/** Every guide, in the order the index lists them. */
export function readGuides(): Promise<Guide[]> {
  return Promise.all(GUIDES.map(entry => readGuide(entry.slug) as Promise<Guide>))
}

/** The part of a guide's title the index and search show: the title as written. */
export function guideSummary(guide: Guide): { slug: string; title: string; headings: Pick<Heading, 'level' | 'text' | 'id'>[] } {
  return {
    slug: guide.slug,
    title: guide.title,
    headings: guide.headings.filter(heading => heading.level <= 4).map(({ level, text, id }) => ({ level, text, id })),
  }
}
