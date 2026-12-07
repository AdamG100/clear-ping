/**
 * Finding things by typing part of their name, for the quick switcher.
 *
 * Every word typed has to match somewhere in the text: as the whole text, at
 * the start of it or of one of its words, anywhere inside it, or as its
 * letters in order ("mnt" finds "Monitors"). Each word scores by how good the
 * match is and the scores add up; the better the match, the higher it ranks.
 * Pure.
 */

const WORD_START = /[^\p{L}\p{N}]/u

/** How well one word matches a text, or null when it does not. */
function scoreWord(word: string, text: string): number | null {
  if (text === word) return 100
  if (text.startsWith(word)) return 80
  const at = text.indexOf(word)
  if (at !== -1) {
    // Several occurrences: the first one that starts a word is the best.
    for (let from = at; from !== -1; from = text.indexOf(word, from + 1)) {
      if (from === 0 || WORD_START.test(text[from - 1])) return 60
    }
    return 40
  }
  // The letters in order, the tighter together the better. Short words are
  // not stretched across a whole text: that would match almost anything.
  if (word.length < 3) return null
  let position = -1
  let gaps = 0
  for (const letter of word) {
    const next = text.indexOf(letter, position + 1)
    if (next === -1) return null
    if (position !== -1) gaps += next - position - 1
    position = next
  }
  return gaps > word.length ? null : Math.max(1, 20 - gaps)
}

/**
 * How well `query` matches `text`, higher for better, or null when it does
 * not match. An empty query matches everything equally.
 */
export function fuzzyScore(query: string, text: string): number | null {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  if (words.length === 0) return 0
  const haystack = text.toLowerCase()
  let total = 0
  for (const word of words) {
    const score = scoreWord(word, haystack)
    if (score === null) return null
    total += score
  }
  // Between two equal matches the shorter text is the closer one.
  return total - Math.min(haystack.length, 100) * 0.01
}

/** The best of several texts an item can be found by (its name, its address). */
export function bestScore(query: string, texts: (string | undefined)[]): number | null {
  let best: number | null = null
  for (const text of texts) {
    if (!text) continue
    const score = fuzzyScore(query, text)
    if (score !== null && (best === null || score > best)) best = score
  }
  return best
}

/** The items that match, best first; equal matches keep the order they came in. */
export function rankBy<T>(items: T[], query: string, textsOf: (item: T) => (string | undefined)[]): T[] {
  if (query.trim() === '') return items
  return items
    .map((item, index) => ({ item, index, score: bestScore(query, textsOf(item)) }))
    .filter((entry): entry is { item: T; index: number; score: number } => entry.score !== null)
    .sort((a, b) => b.score - a.score || a.index - b.index)
    .map(entry => entry.item)
}
