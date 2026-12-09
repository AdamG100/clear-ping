import { describe, expect, it } from 'vitest'
import { ownerName } from './owner'

describe('ownerName', () => {
  it('drops the handle in front of the organisation', () => {
    expect(ownerName('EXAMPLENET - Example, Inc.')).toBe('Example, Inc.')
    expect(ownerName('EXAMPLE-AS-1 - Example Hosting Ltd')).toBe('Example Hosting Ltd')
  })

  it('keeps a name with no handle, or only a handle', () => {
    expect(ownerName('Example Hosting Ltd')).toBe('Example Hosting Ltd')
    expect(ownerName('EXAMPLENET')).toBe('EXAMPLENET')
    expect(ownerName('  Example - East  ')).toBe('Example - East')
  })
})
