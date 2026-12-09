/**
 * The organisation a network is registered to, without the handle in front:
 * "EXAMPLENET - Example, Inc." reads as "Example, Inc.". A name that is only
 * a handle, or has none, is kept as it is.
 */
export function ownerName(name: string): string {
  const match = /^[A-Z0-9][A-Z0-9._-]*\s+-\s+(.+)$/.exec(name.trim())
  return match ? match[1] : name.trim()
}
