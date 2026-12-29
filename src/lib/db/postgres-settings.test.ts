import { describe, expect, it } from 'vitest'
import { ownPostgres, usesBuiltInPostgres } from './postgres-settings'

const OWN = { CLEARPING_BUILTIN_POSTGRES: 'false', CLEARPING_POSTGRES_HOST: 'db.example.net', CLEARPING_POSTGRES_PASSWORD: 'secret-word' }

describe('which PostgreSQL to use', () => {
  it('is the built-in one unless told otherwise', () => {
    expect(usesBuiltInPostgres({})).toBe(true)
    expect(usesBuiltInPostgres({ CLEARPING_BUILTIN_POSTGRES: 'true' })).toBe(true)
    expect(usesBuiltInPostgres({ CLEARPING_BUILTIN_POSTGRES: ' False ' })).toBe(false)
  })

  it('refuses to guess when the settings disagree or make no sense', () => {
    expect(() => usesBuiltInPostgres({ CLEARPING_POSTGRES_HOST: 'db.example.net' })).toThrow('CLEARPING_BUILTIN_POSTGRES=false')
    expect(() => usesBuiltInPostgres({ CLEARPING_BUILTIN_POSTGRES: 'maybe' })).toThrow('maybe')
  })
})

describe('reaching a server of your own', () => {
  it('fills in what is usual', () => {
    expect(ownPostgres(OWN)).toEqual({ host: 'db.example.net', port: 5432, database: 'clearping', user: 'clearping', password: 'secret-word', ssl: false })
  })

  it('names everything that is missing', () => {
    expect(() => ownPostgres({})).toThrow('Set CLEARPING_POSTGRES_HOST and CLEARPING_POSTGRES_PASSWORD')
    // Given as nothing: a server that asks for no password.
    expect(ownPostgres({ ...OWN, CLEARPING_POSTGRES_PASSWORD: '' }).password).toBe('')
  })

  it.each(['0', '70000', 'abc', '54.5'])('refuses the port %s', port => {
    expect(() => ownPostgres({ ...OWN, CLEARPING_POSTGRES_PORT: port })).toThrow('not a port')
  })

  it('encrypts as asked, and never less than asked', () => {
    const ssl = (value: string) => ownPostgres({ ...OWN, CLEARPING_POSTGRES_SSL: value }).ssl
    expect(ssl('off')).toBe(false)
    expect(ssl('Verify')).toEqual({ rejectUnauthorized: true })
    expect(() => ssl('verify-full')).toThrow('verify-full')
    // Encrypted without checking who answers is not offered.
    expect(() => ssl('require')).toThrow('CLEARPING_POSTGRES_SSL_CA')
    expect(() => ownPostgres({ ...OWN, CLEARPING_POSTGRES_SSL: 'verify', CLEARPING_POSTGRES_SSL_CA: '/no/such/file' })).toThrow('CLEARPING_POSTGRES_SSL_CA')
  })
})
