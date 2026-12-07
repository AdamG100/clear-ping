'use client'

import { useEffect, useRef } from 'react'
import { isTypingTarget, resolveKey, SEQUENCE_MS, type ShortcutAction } from '@/lib/navigation/shortcuts'

export type ShortcutHandlers = Partial<Record<ShortcutAction, () => void>> & {
  /** Ctrl K / Cmd K: works whatever has the keyboard. */
  switcher?: () => void
}

/** Whether a dialog is open: what is behind it is not for shortcuts. */
function dialogIsOpen(): boolean {
  return document.querySelector('[role="dialog"][data-state="open"], [role="alertdialog"][data-state="open"]') !== null
}

/**
 * Every keyboard shortcut, heard in one place (the list they come from is
 * lib/navigation/shortcuts.ts). A shortcut with no handler given is not
 * heard at all, so a key keeps its ordinary meaning where it would do
 * nothing: `/` is only taken on the page that has a search to focus.
 */
export function useShortcuts(handlers: ShortcutHandlers) {
  const latest = useRef(handlers)
  useEffect(() => {
    latest.current = handlers
  })

  useEffect(() => {
    let pending: string[] = []
    let timer: ReturnType<typeof setTimeout> | undefined
    const forget = () => {
      pending = []
      clearTimeout(timer)
    }

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented) return
      const handlers = latest.current

      // The switcher is the one shortcut that is also heard while typing and over a dialog's own.
      if ((event.ctrlKey || event.metaKey) && !event.altKey && event.key.toLowerCase() === 'k') {
        if (!handlers.switcher) return
        event.preventDefault()
        forget()
        handlers.switcher()
        return
      }

      if (event.ctrlKey || event.metaKey || event.altKey) return
      if (isTypingTarget(event.target as HTMLElement | null) || dialogIsOpen()) {
        forget()
        return
      }
      // Pressing a modifier on its own is not a key of a sequence.
      if (event.key === 'Shift') return

      const resolution = resolveKey(pending, event.key)
      if (resolution === null) {
        forget()
        return
      }
      if ('pending' in resolution) {
        event.preventDefault()
        pending = resolution.pending
        clearTimeout(timer)
        timer = setTimeout(forget, SEQUENCE_MS)
        return
      }
      forget()
      const run = handlers[resolution.action]
      if (!run) return
      event.preventDefault()
      run()
    }

    window.addEventListener('keydown', onKeyDown)
    return () => {
      window.removeEventListener('keydown', onKeyDown)
      clearTimeout(timer)
    }
  }, [])
}
