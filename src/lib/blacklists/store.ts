import { getJsonSetting, setJsonSetting } from '@/lib/security/settings-store'

/**
 * The one Microsoft SNDS key for the whole dashboard, kept with the other
 * settings. It covers every address registered to that SNDS account. It is a
 * secret: it is only ever written, and what is read back is whether there is
 * one, never the key.
 */

const KEY = 'blacklists.snds'

/** What a key looks like (a GUID, in practice), so nothing odd goes into the address it is sent in. */
const SHAPE = /^[A-Za-z0-9-]{8,64}$/

export async function getSndsKey(): Promise<string | null> {
  const stored = await getJsonSetting<{ key?: unknown }>(KEY).catch(() => null)
  return typeof stored?.key === 'string' && stored.key ? stored.key : null
}

export async function hasSndsKey(): Promise<boolean> {
  return (await getSndsKey()) !== null
}

/** The key as typed, or an error fit to show. */
export function readSndsKey(input: unknown): { ok: true; key: string } | { ok: false; error: string } {
  const key = typeof input === 'string' ? input.trim() : ''
  if (!key) return { ok: false, error: 'Paste the key from Automated Data Access in Microsoft SNDS' }
  if (!SHAPE.test(key)) return { ok: false, error: 'That does not look like an SNDS key: it is letters, digits and dashes, such as the one Automated Data Access shows' }
  return { ok: true, key }
}

/** Keep a key, or with null take it away. */
export async function setSndsKey(key: string | null): Promise<void> {
  await setJsonSetting(KEY, key ? { key } : {})
}
