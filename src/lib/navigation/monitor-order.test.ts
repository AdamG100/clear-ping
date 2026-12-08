import { describe, expect, it } from 'vitest'
import { buildSidebarLayout } from '@/lib/targets/sidebar-layout'
import { monitorOrder, neighbours } from './monitor-order'

const target = (id: string, group: string | undefined, sortOrder: number) => ({ id, group, sortOrder })

describe('monitor order', () => {
  const layout = buildSidebarLayout(
    [target('c', 'Home', 1), target('a', 'Home', 0), target('d', 'Home/Lab', 0), target('e', 'Away', 0), target('f', undefined, 0)],
    [{ groupName: 'Home', sortOrder: 0 }, { groupName: 'Away', sortOrder: 1 }]
  )

  it('follows the table: a group, what is inside it, then the next group', () => {
    expect(monitorOrder(layout)).toEqual(['a', 'c', 'd', 'e', 'f'])
  })

  it('finds the neighbours, and none past either end', () => {
    const order = monitorOrder(layout)
    expect(neighbours(order, 'c')).toEqual({ previous: 'a', next: 'd' })
    expect(neighbours(order, 'a')).toEqual({ previous: null, next: 'c' })
    expect(neighbours(order, 'f')).toEqual({ previous: 'e', next: null })
    expect(neighbours(order, 'zzz')).toEqual({ previous: null, next: null })
  })
})
