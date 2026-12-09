'use client'

import { useEffect, useState } from 'react'

/** Said on the window when the Microsoft SNDS key is set or removed, so forms that mention it follow at once. */
const SNDS_CHANGED = 'clearping:snds-changed'

export function announceSndsChanged(): void {
  window.dispatchEvent(new Event(SNDS_CHANGED))
}

/** What to tell someone about Microsoft's lists when no key is set. */
export const SNDS_HINT = 'Add a Microsoft SNDS key in Settings to include Outlook, Hotmail and Live'

/** Whether a Microsoft SNDS key is set: null until it is known. */
export function useSndsConfigured(): boolean | null {
  const [configured, setConfigured] = useState<boolean | null>(null)
  useEffect(() => {
    let live = true
    const load = async () => {
      const response = await fetch('/api/blacklists/snds', { cache: 'no-store' }).catch(() => null)
      const body = await response?.json().catch(() => null)
      if (live && response?.ok) setConfigured(body.configured === true)
    }
    void load()
    window.addEventListener(SNDS_CHANGED, load)
    return () => {
      live = false
      window.removeEventListener(SNDS_CHANGED, load)
    }
  }, [])
  return configured
}
