import { expect, it, vi } from 'vitest'

const ask = vi.fn(async (path: string) => {
  const networks = [
    { asn: 64500, netfac_set: [{ fac_id: 1, name: 'DC1' }, { fac_id: 2, name: 'DC2' }] },
    { asn: 64501, netfac_set: [{ fac_id: 2, name: 'DC2' }, { fac_id: 3, name: 'DC3' }] },
  ]
  // Asked of a network it does not have, or with a filter it ignores, it can answer with others.
  return path.includes('64502') ? networks : networks.filter(each => path.includes(String(each.asn)))
})
vi.mock('./exchanges', () => ({ askPeeringDb: ask }))
const { sharedFacilities } = await import('./facilities')

it('names only the data centres both networks are in, once both are read', async () => {
  expect(sharedFacilities(64500, 64501)).toBeUndefined()
  await vi.waitFor(() => expect(sharedFacilities(64500, 64501)).toEqual(['DC2']))
  expect(ask).toHaveBeenCalledTimes(2)
})

it('takes nothing from an answer about other networks', async () => {
  await vi.waitFor(() => expect(sharedFacilities(64500, 64502)).toEqual([]))
})
