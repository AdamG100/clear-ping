'use client'

import { useEffect, useState } from 'react'
import { useSignedIn } from '../dashboard/use-signed-in'

/** Said on the window when the Microsoft SNDS key is set or removed, so forms that mention it follow at once. */
const SNDS_CHANGED = 'clearping:snds-changed'

export function announceSndsChanged(): void {
  window.dispatchEvent(new Event(SNDS_CHANGED))
}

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

/** Said on the window to ask the dashboard to open Settings → Blacklists. */
const OPEN_SNDS_KEY = 'clearping:open-snds-key'
let focusKeyField = false

/** Take Settings → Blacklists, and put the cursor in the key field when it is there. */
export function openSndsSettings(): void {
  focusKeyField = true
  window.dispatchEvent(new Event(OPEN_SNDS_KEY))
}

/** For the dashboard: runs `handler` when something asks for the key to be added. */
export function onOpenSndsSettings(handler: () => void): () => void {
  window.addEventListener(OPEN_SNDS_KEY, handler)
  return () => window.removeEventListener(OPEN_SNDS_KEY, handler)
}

/** True once after the key field was asked for, so it is focused only when someone came to add a key. */
export function takeKeyFieldFocus(): boolean {
  const wanted = focusKeyField
  focusKeyField = false
  return wanted
}

/**
 * Whether Microsoft's lists are set up, and whether this person can add the key
 * (Settings is an admin's). Nobody signed in with sign-in off is free to.
 */
export function useSndsSetup(): { configured: boolean | null; canAdd: boolean } {
  const configured = useSndsConfigured()
  const signedIn = useSignedIn()
  return { configured, canAdd: !signedIn || signedIn.role === 'admin' }
}
