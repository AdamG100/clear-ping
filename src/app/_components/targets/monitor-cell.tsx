import { Tooltip } from '@/components/arc/tooltip/tooltip'
import type { DropdownItem } from '@/components/arc/dropdown-menu/dropdown-menu'
import type { Target } from '@/types/probe'
import { RightClickMenu } from '../monitors/menu'
import { Masked } from '../privacy/masked'

/** A monitor's name in a group's table: it opens the monitor, and a right-click opens what can be done to it. */
export function MonitorCell({ target, address, onOpen, menuFor }: {
  target: Target
  /** Shown beside the name where there is room. Left out where it says nothing more than the name. */
  address?: string
  onOpen: (id: string) => void
  menuFor: (target: Target) => DropdownItem[]
}) {
  return (
    <RightClickMenu label={`Actions for ${target.name}`} items={menuFor(target)}>
      <span className="flex min-w-0 items-center gap-2">
        <Tooltip content={`Open ${target.name}`}>
          <button
            type="button"
            onClick={() => onOpen(target.id)}
            className="min-w-0 cursor-pointer truncate text-left font-medium text-foreground underline-offset-2 hover:underline"
          >
            <Masked text value={target.name} />
          </button>
        </Tooltip>
        {address && address !== target.name && (
          <span className="hidden min-w-0 truncate font-mono text-xs text-muted-foreground @5xl/main:inline">
            <Masked text value={address} />
          </span>
        )}
      </span>
    </RightClickMenu>
  )
}
