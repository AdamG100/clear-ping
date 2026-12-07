'use client'

import { useSyncExternalStore } from 'react'

const noSubscription = () => () => {}

/** Whether this is an Apple device, where the shortcut is Command and not Control. Control on the server, so the first render matches. */
export function useIsMac(): boolean {
  return useSyncExternalStore(noSubscription, () => /Mac|iPhone|iPad/.test(navigator.platform), () => false)
}

/** What the quick switcher's shortcut is called on this device: "Ctrl K" or "⌘ K". */
export function useSwitcherShortcut(): string {
  return useIsMac() ? '⌘ K' : 'Ctrl K'
}

/** A key as it is drawn in a hint. */
export function Kbd({ children }: { children: React.ReactNode }) {
  return (
    <kbd className="inline-flex h-5 min-w-5 items-center justify-center rounded-md border border-border bg-muted px-1.5 font-mono text-[11px] font-normal text-muted-foreground">
      {children}
    </kbd>
  )
}
