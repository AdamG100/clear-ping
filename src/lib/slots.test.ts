import { describe, expect, it } from 'vitest'
import { Slots } from './slots'

/** Work that finishes when told to, and counts how much of it runs at once. */
function work() {
  const finish: (() => void)[] = []
  const seen = { running: 0, most: 0 }
  const job = async () => {
    seen.running++
    seen.most = Math.max(seen.most, seen.running)
    await new Promise<void>(resolve => finish.push(resolve))
    seen.running--
  }
  return { finish, seen, job }
}
const settle = () => new Promise(resolve => setTimeout(resolve))

describe('slots', () => {
  it('runs no more at once than there are slots, and all of them in the end', async () => {
    const slots = new Slots(2)
    const { finish, seen, job } = work()
    const all = Promise.all(Array.from({ length: 5 }, () => slots.run(job)))
    for (let done = 0; done < 5; done++) {
      await settle()
      expect(seen.running).toBeLessThanOrEqual(2)
      finish.shift()!()
    }
    await all
    expect(seen.most).toBe(2)
  })

  it('gives the slot back when the work fails', async () => {
    const slots = new Slots(1)
    await expect(slots.run(async () => { throw new Error('no') })).rejects.toThrow('no')
    await expect(slots.run(async () => 'yes')).resolves.toBe('yes')
  })

  it('turns work away once enough is waiting', async () => {
    const slots = new Slots(1, 1, () => new Error('busy'))
    const { finish, job } = work()
    const first = slots.run(job)
    const second = slots.run(job)
    await expect(slots.run(job)).rejects.toThrow('busy')
    finish.shift()!()
    await settle()
    finish.shift()!()
    await Promise.all([first, second])
  })
})
