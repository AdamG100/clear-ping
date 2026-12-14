import { describe, expect, it } from 'vitest'
import type { ExchangeData } from './exchanges'
import { handoverOf, type HandoverInput } from './handover'
import { addressKey } from './prefix'

// Addresses from 198.18.0.0/15 and the documentation ranges are not public, so
// the hops here use a few that are, with networks from the documentation range.
const HOME = 64500
const CONTENT = 64501
const CARRIER = 64502
const JINX = { name: 'JINX', city: 'Johannesburg', country: 'ZA' }

const exchanges: ExchangeData = {
  lans: [{ prefix: '5.5.5.0/24', exchange: JINX }],
  exchanges: [JINX],
  members: { [HOME]: [0], [CONTENT]: [0] },
  ports: { [addressKey('5.5.5.9')!]: CONTENT },
}

const own = { hop: 2, address: '6.6.6.1', asn: HOME }
const edge = { hop: 3, address: '7.7.7.1', asn: CONTENT }
const end = { hop: 4, address: '7.7.8.8', asn: CONTENT }

function judge(hops: HandoverInput['hops'], changes: Partial<HandoverInput> = {}) {
  return handoverOf({
    hops, destination: end.address, home: [HOME], origins: [CONTENT], exchanges,
    sharedFacilities: () => ['Example DC1'], confirmed: [], ...changes,
  })
}

describe('how a network hands traffic on', () => {
  it('is a likely PNI straight into the other network, though both are on an exchange', () => {
    expect(judge([{ hop: 1, address: '192.168.1.1', asn: null }, own, edge, end])).toMatchObject({
      kind: 'likely-pni', from: HOME, to: CONTENT, hop: 3, facilities: ['Example DC1'], sharedExchanges: ['JINX'], confirmed: false,
    })
  })

  it('is the exchange when a hop is on its LAN, even between networks with a confirmed PNI', () => {
    const lan = { hop: 3, address: '5.5.5.9', asn: CONTENT }
    expect(judge([own, lan, end], { confirmed: [{ from: HOME, to: CONTENT }] })).toMatchObject({ kind: 'exchange', exchange: 'JINX', to: CONTENT, confirmed: true })
  })

  it('is transit into a network that does not announce the prefix', () => {
    expect(judge([own, { hop: 3, address: '8.8.1.1', asn: CARRIER }, end])).toMatchObject({ kind: 'transit', to: CARRIER })
  })

  it('is a PNI once confirmed, whichever way round, and whatever the trace leaves out', () => {
    const confirmed = [{ from: CONTENT, to: HOME }]
    expect(judge([own, edge, end], { confirmed })).toMatchObject({ kind: 'pni', confirmed: true })
    expect(judge([own, { hop: 3, address: null, asn: null }, end], { confirmed }).kind).toBe('pni')
  })

  it('cannot tell when the hop between the two did not answer', () => {
    expect(judge([own, { hop: 3, address: null, asn: null }, end])).toMatchObject({ kind: 'unclear', why: 'no-answer', to: CONTENT })
  })

  it('cannot tell when the destination itself is the first hop past the network', () => {
    expect(judge([own, end])).toMatchObject({ kind: 'unclear', why: 'destination' })
  })

  it('cannot tell with an exchange in common and no data centre', () => {
    expect(judge([own, edge, end], { sharedFacilities: () => [] })).toMatchObject({ kind: 'unclear', why: 'no-facility' })
  })

  it('waits for what is still being looked up', () => {
    expect(judge([own, { ...edge, asn: undefined }, end]).why).toBe('looking-up')
    expect(judge([own, edge, end], { sharedFacilities: () => undefined }).why).toBe('looking-up')
    expect(judge([own, edge, end], { home: [] }).why).toBe('looking-up')
  })

  it('does not call a PNI without the exchanges to rule out', () => {
    expect(judge([own, edge, end], { exchanges: null })).toMatchObject({ kind: 'unclear', why: 'no-exchanges' })
  })

  it('never leaves a network that announces the prefix itself', () => {
    expect(judge([own], { origins: [HOME] }).kind).toBe('own')
    expect(judge([own]).why).toBe('no-handover')
  })
})
