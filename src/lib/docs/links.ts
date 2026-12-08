/**
 * Where a link or an image in a guide goes once the guide is a page of
 * ClearPing. Pure.
 *
 * The guides are written to read on GitHub too, so they link to each other as
 * files (`monitors.md#groups`, `./alerting.md`) and to the repository by
 * relative path. Here a guide becomes `/docs/monitors#groups`, a screenshot is
 * served from `/docs/screenshots/`, and anything else in the repository (the
 * source, a compose file, CONTRIBUTING.md) is its page on GitHub.
 */

import { posix } from 'node:path'

const REPO_FILES = 'https://github.com/AdamG100/clear-ping/blob/main/'

export type DocLink =
  /** Another guide, a screenshot or a place on this page: stays in ClearPing. */
  | { kind: 'internal'; href: string }
  /** Somewhere else: opens in a new tab. */
  | { kind: 'external'; href: string }

/**
 * `target` as the guide wrote it, with `guides` the names of the guides that
 * are pages (without `.md`). Returns null for what must not be a link at all
 * (a `javascript:` address, say).
 */
export function docLink(target: string, guides: ReadonlySet<string>): DocLink | null {
  if (target.startsWith('#')) return { kind: 'internal', href: target }
  if (/^https?:\/\//i.test(target) || /^mailto:/i.test(target)) return { kind: 'external', href: target }
  if (/^[a-z][a-z0-9+.-]*:/i.test(target) || target.startsWith('//')) return null
  if (target.startsWith('/')) return { kind: 'internal', href: target }

  const hash = target.indexOf('#')
  const path = hash === -1 ? target : target.slice(0, hash)
  const fragment = hash === -1 ? '' : target.slice(hash)
  const inRepo = posix.normalize(posix.join('docs', path))

  const guide = /^docs\/([^/]+)\.md$/.exec(inRepo)?.[1]
  if (guide && guides.has(guide)) return { kind: 'internal', href: `/docs/${guide}${fragment}` }
  if (inRepo.startsWith('docs/screenshots/')) return { kind: 'internal', href: `/${inRepo}` }
  if (inRepo.startsWith('..')) return null
  return { kind: 'external', href: `${REPO_FILES}${inRepo}${fragment}` }
}
