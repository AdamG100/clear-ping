/**
 * Work asked for by people, a few pieces at a time: the rest wait their turn,
 * first come first served. What is asked for from a page or a script has no
 * pace of its own, and each piece can start a program or send packets, so
 * without this a script could start hundreds of them at once.
 */
export class Slots {
  private running = 0
  private readonly waiting: (() => void)[] = []

  /** `maxWaiting` turns work away, with `busy`, once that many are waiting. Left out, any number may wait. */
  constructor(
    private readonly size: number,
    private readonly maxWaiting = Infinity,
    private readonly busy: () => Error = () => new Error('Too much is running. Try again in a moment.')
  ) {}

  async run<T>(work: () => Promise<T>): Promise<T> {
    if (this.running >= this.size) {
      if (this.waiting.length >= this.maxWaiting) throw this.busy()
      // Handed the slot of the one that finished, so nobody can take it in between.
      await new Promise<void>(resolve => this.waiting.push(resolve))
    } else {
      this.running++
    }
    try {
      return await work()
    } finally {
      const next = this.waiting.shift()
      if (next) next()
      else this.running--
    }
  }
}
