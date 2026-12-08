import { groupsInOrder, type SidebarLayout } from '@/lib/targets/sidebar-layout'

/**
 * Every monitor in the order the Monitors page lists them: each group's own
 * monitors, then the groups inside it, one group after another.
 */
export function monitorOrder(layout: SidebarLayout): string[] {
  return groupsInOrder(layout).flatMap(group => layout.items[group] ?? [])
}

/** The monitors either side of `id` in that order, or null at either end (and for one that is not in it). */
export function neighbours(order: string[], id: string): { previous: string | null; next: string | null } {
  const at = order.indexOf(id)
  if (at === -1) return { previous: null, next: null }
  return { previous: order[at - 1] ?? null, next: order[at + 1] ?? null }
}
