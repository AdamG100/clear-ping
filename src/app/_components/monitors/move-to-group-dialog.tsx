'use client'

import { useState } from 'react'
import { Button } from '@/components/arc/button/button'
import { Dialog, DialogContent } from '@/components/arc/dialog/dialog'
import { Select } from '@/components/arc/select/select'
import { groupLabel } from '@/lib/targets/group-path'

/** The select cannot hold an empty value, so "no group" needs a name. */
const NO_GROUP = '__none__'

function MoveBody({ count, groups, onMove, onClose }: { count: number; groups: string[]; onMove: (group: string) => void; onClose: () => void }) {
  const [group, setGroup] = useState(groups[0] ?? NO_GROUP)
  return (
    <div className="space-y-4 text-foreground">
      <Select
        label="Group"
        value={group}
        onValueChange={setGroup}
        options={[
          ...groups.map(path => ({ value: path, label: groupLabel(path) })),
          { value: NO_GROUP, label: 'No group' },
        ]}
      />
      <div className="flex justify-end gap-2 border-t border-border pt-4">
        <Button type="button" variant="secondary" onClick={onClose}>Cancel</Button>
        <Button type="button" onClick={() => { onMove(group === NO_GROUP ? '' : group); onClose() }}>
          Move {count} monitor{count === 1 ? '' : 's'}
        </Button>
      </div>
    </div>
  )
}

/** Choosing the group the ticked monitors are put in, at the end of its list. */
export function MoveToGroupDialog({ open, onOpenChange, count, groups, onMove }: { open: boolean; onOpenChange: (open: boolean) => void; count: number; groups: string[]; onMove: (group: string) => void }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent title="Move to group" description="They go to the end of the group you choose, whatever group they are in now.">
        <MoveBody count={count} groups={groups} onMove={onMove} onClose={() => onOpenChange(false)} />
      </DialogContent>
    </Dialog>
  )
}
