/**
 * GitHub's alert syntax in a guide, so the same file is a callout here and on
 * GitHub:
 *
 *   > [!NOTE]
 *   > Text.
 *
 * `remarkAlerts` finds a blockquote whose first line is `[!KIND]`, takes the
 * marker out and leaves the kind on the quote as `dataAlert`. A quote without
 * a marker is left alone. Pure: it only reshapes the Markdown tree.
 */

import type { Blockquote, Nodes, Parent, Text } from 'mdast'

export const ALERT_KINDS = ['note', 'tip', 'important', 'warning', 'caution'] as const
export type AlertKind = (typeof ALERT_KINDS)[number]

export function isAlertKind(value: unknown): value is AlertKind {
  return typeof value === 'string' && (ALERT_KINDS as readonly string[]).includes(value)
}

const MARKER = /^\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\][ \t]*(?:\r?\n|$)/i

/** Takes the marker off a blockquote and returns its kind, or null if it has none. */
function takeMarker(quote: Blockquote): AlertKind | null {
  const paragraph = quote.children[0]
  if (paragraph?.type !== 'paragraph') return null
  const first = paragraph.children[0]
  if (first?.type !== 'text') return null
  const match = MARKER.exec(first.value)
  if (!match) return null

  const rest = first.value.slice(match[0].length)
  if (rest) (first as Text).value = rest
  else paragraph.children.shift()
  if (paragraph.children.length === 0) quote.children.shift()
  return match[1].toLowerCase() as AlertKind
}

function visit(node: Nodes): void {
  if (node.type === 'blockquote') {
    const kind = takeMarker(node)
    if (kind) node.data = { ...node.data, hProperties: { dataAlert: kind } }
  }
  if ('children' in node) for (const child of (node as Parent).children) visit(child)
}

export function remarkAlerts() {
  return (tree: Nodes) => visit(tree)
}
