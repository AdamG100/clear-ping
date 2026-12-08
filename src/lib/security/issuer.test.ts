import { describe, expect, it } from 'vitest'
import { issuerProblem } from './issuer'

describe('issuerProblem', () => {
  it('takes an http or https address', () => {
    expect(issuerProblem('https://auth.example.com/application/o/clear-ping/')).toBeNull()
    expect(issuerProblem('http://localhost:9000/application/o/clear-ping/')).toBeNull()
    expect(issuerProblem('http://auth.example.com/application/o/clear-ping/')).toBeNull()
  })

  it('says plainly what is wrong with anything else', () => {
    expect(issuerProblem('')).toMatch(/Give the issuer/)
    expect(issuerProblem('not-a-url')).toMatch(/not a web address/)
    expect(issuerProblem('ftp://auth.example.com/')).toMatch(/https/)
  })
})
