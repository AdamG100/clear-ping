/**
 * The newly read copy of some data, with every part that says the same as the
 * copy already held swapped for that copy.
 *
 * The dashboard reads its monitors again every half minute. Each read gives
 * objects that are new even where nothing changed, and React redraws anything
 * handed a new object. Keeping the old one wherever the content matches means
 * only the monitors that really changed are redrawn, and when none did, state
 * set to the result is the very same value and nothing is redrawn at all.
 */
export function keepUnchanged<T>(held: unknown, read: T): T {
  if (Object.is(held, read)) return read

  if (held instanceof Date && read instanceof Date) return held.getTime() === read.getTime() ? (held as T) : read

  if (Array.isArray(held) && Array.isArray(read)) {
    let same = held.length === read.length
    const kept = read.map((item, index) => {
      const one = keepUnchanged(held[index], item)
      if (one !== held[index]) same = false
      return one
    })
    return (same ? held : kept) as T
  }

  if (isPlain(held) && isPlain(read)) {
    const keys = Object.keys(read)
    let same = Object.keys(held).length === keys.length
    const kept: Record<string, unknown> = {}
    for (const key of keys) {
      const one = keepUnchanged(held[key], read[key])
      if (one !== held[key] || !(key in held)) same = false
      kept[key] = one
    }
    return (same ? held : kept) as T
  }

  return read
}

function isPlain(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null) return false
  const proto = Object.getPrototypeOf(value)
  return proto === Object.prototype || proto === null
}
