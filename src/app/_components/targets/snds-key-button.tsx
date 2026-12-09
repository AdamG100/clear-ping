'use client'

import { Button } from '@/components/arc/button/button'
import { openSndsSettings } from './use-snds'

/**
 * Where to add the Microsoft SNDS key: a button to Settings → Blacklists for
 * someone who may add it, and a line saying who to ask for anyone else.
 */
export function AddSndsKey({ canAdd, variant = 'secondary', newTab }: { canAdd: boolean; variant?: 'secondary' | 'ghost'; newTab?: boolean }) {
  if (!canAdd) return <span className="text-xs text-muted-foreground">Ask an admin to add a Microsoft SNDS key</span>
  if (newTab)
    return (
      <a href="/settings/blacklists" target="_blank" rel="noopener" className="text-sm font-medium text-primary underline-offset-2 hover:underline">
        Add key<span className="sr-only"> (opens Settings in a new tab)</span>
      </a>
    )
  return (
    <Button type="button" variant={variant} size="sm" onClick={openSndsSettings}>
      Add key
    </Button>
  )
}
