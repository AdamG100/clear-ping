'use client'

import { Dialog, DialogContent } from '@/components/arc/dialog/dialog'
import { SHORTCUTS, type Shortcut } from '@/lib/navigation/shortcuts'
import { Kbd, useSwitcherShortcut } from './modifier-key'

const SCOPES: Shortcut['scope'][] = ['Anywhere', 'Monitors', 'On a monitor']

/** Every keyboard shortcut, read from the same list the keys are handled by. */
export function ShortcutsDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const switcher = useSwitcherShortcut()
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent title="Keyboard shortcuts" description="They are left alone while you type in a field or a dialog is open.">
        <div className="flex flex-col gap-5">
          {SCOPES.map(scope => {
            const rows: { keys: string[]; description: string }[] = [
              ...(scope === 'Anywhere' ? [{ keys: switcher.split(' '), description: 'Open the quick switcher' }] : []),
              ...SHORTCUTS.filter(shortcut => shortcut.scope === scope),
            ]
            return (
              <section key={scope} aria-label={scope}>
                <h3 className="mb-2 text-xs font-medium text-muted-foreground">{scope}</h3>
                <ul className="flex flex-col gap-2">
                  {rows.map(row => (
                    <li key={row.description} className="flex items-center justify-between gap-4">
                      <span className="text-foreground">{row.description}</span>
                      <span className="flex shrink-0 items-center gap-1">
                        {row.keys.map((key, index) => (
                          <span key={index} className="flex items-center gap-1">
                            {index > 0 && row.keys.length === 2 && row.keys[0] === 'g' && <span className="text-xs text-muted-foreground">then</span>}
                            <Kbd>{key}</Kbd>
                          </span>
                        ))}
                      </span>
                    </li>
                  ))}
                </ul>
              </section>
            )
          })}
        </div>
      </DialogContent>
    </Dialog>
  )
}
