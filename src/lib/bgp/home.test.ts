import { describe, expect, it, vi } from 'vitest'

vi.mock('../db/database', () => ({ getAllTargets: async () => [] }))
vi.mock('../probe-agents/client', () => ({ runTrace: async () => null }))
vi.mock('../probe-agents/probes', () => ({ localProbeName: async () => 'Local' }))
vi.mock('../probe-agents/location', () => ({
  foundPlaces: async () => new Map([
    ['local', { asn: 64500, network: 'Local ISP' }],
    ['east', { asn: 64501, network: 'East ISP' }],
    ['west', { asn: 64502, network: 'West ISP' }],
  ]),
}))
vi.mock('../probe-agents/store', () => ({ listProbeAgents: async () => [{ id: 'east', name: 'East' }, { id: 'west', name: 'West' }] }))
vi.mock('./store', () => ({ latestProbeHops: async () => new Map(), getExcludedAgents: async () => ['west'], listBgpTraces: async () => [], recordBgpTrace: async () => {} }))

const { crossingRuns, probeOwners, routingProbes } = await import('./home')

const jinx = { crossing: 'JINX', likely: null }
const napafrica = { crossing: 'NAPAfrica IX Johannesburg', likely: null }
const none = { crossing: null, likely: null }

describe('crossingRuns', () => {
  it('gathers traces that crossed the same way, newest first', () => {
    const runs = crossingRuns([
      { at: 50, crossed: jinx },
      { at: 40, crossed: jinx },
      { at: 30, crossed: napafrica },
      { at: 20, crossed: none },
      { at: 10, crossed: none },
    ])
    expect(runs).toEqual([
      { from: 40, to: 50, traces: 2, crossing: 'JINX', likely: null },
      { from: 30, to: 30, traces: 1, crossing: 'NAPAfrica IX Johannesburg', likely: null },
      { from: 10, to: 20, traces: 2, crossing: null, likely: null },
    ])
  })

  it('tells apart different likely exchanges', () => {
    const runs = crossingRuns([
      { at: 20, crossed: { crossing: null, likely: ['JINX'] } },
      { at: 10, crossed: { crossing: null, likely: ['JINX', 'NAPAfrica IX Johannesburg'] } },
    ])
    expect(runs).toHaveLength(2)
  })

  it('has nothing to gather with no traces', () => {
    expect(crossingRuns([])).toEqual([])
  })
})

describe('routing probe networks', () => {
  const probe = (name: string, detectedAsn: number | null, included = true) => ({
    id: name, name, included, detectedAsn, network: null,
  })
  const local = probe('local', 64500)

  it('discovers local and remote networks before opening any prefix', async () => {
    const discovery = await routingProbes([])
    expect(discovery.local).toMatchObject({ detectedAsn: 64500, network: 'Local ISP' })
    expect(discovery.agents[1]).toMatchObject({ included: false, detectedAsn: 64502 })
    expect([...discovery.mine]).toEqual([[64500, 'Local'], [64501, 'East']])
    expect((await routingProbes([], false)).mine.size).toBe(0)
  })

  it('uses distinct detected ASNs without manual input and skips unknown and excluded probes', () => {
    const agents = [probe('east', 64501), probe('west', 64502), probe('shared', 64501), probe('pending', null), probe('excluded', 64503, false)]
    expect([...probeOwners(local, agents, [])]).toEqual([[64500, 'local'], [64501, 'east'], [64502, 'west']])
  })

  it('overrides only the local probe and keeps remote networks automatic', () => {
    expect([...probeOwners(local, [probe('east', 64501)], [64502, 64503])]).toEqual([[64502, 'local'], [64503, 'local'], [64501, 'east']])
  })
})
