export class QueueFullError extends Error {}
export class ExpiredError extends Error {}

interface Job {
  urgent: boolean
  expiresAt: number
  run(): Promise<void>
  expire(): void
}

export interface QueueOptions {
  /** Someone is waiting on the answer, so it goes before automatic work. */
  urgent?: boolean
}

/**
 * Runs one job at a time. All the models share one of these, because two of them
 * working at once on the same few cores take several times longer than in turn.
 * Translations nobody will scroll back for are dropped instead of piling up when
 * a channel moves faster than the model.
 */
export class WorkQueue {
  readonly #waiting: Job[] = []
  #running = false

  constructor(
    private readonly maximumWaiting = 20,
    private readonly maximumWaitMilliseconds = 60_000,
    private readonly now: () => number = Date.now,
  ) {}

  add<T>(task: () => Promise<T>, options: QueueOptions = {}): Promise<T> {
    if (this.#waiting.length >= this.maximumWaiting) {
      return Promise.reject(new QueueFullError('Too many translations are waiting.'))
    }
    return new Promise<T>((resolve, reject) => {
      const job: Job = {
        urgent: options.urgent ?? false,
        expiresAt: this.now() + this.maximumWaitMilliseconds,
        run: () => task().then(resolve, reject),
        expire: () => reject(new ExpiredError('This translation waited too long.')),
      }
      const firstRoutine = this.#waiting.findIndex((other) => !other.urgent)
      if (job.urgent && firstRoutine >= 0) this.#waiting.splice(firstRoutine, 0, job)
      else this.#waiting.push(job)
      void this.#drain()
    })
  }

  async #drain(): Promise<void> {
    if (this.#running) return
    this.#running = true
    for (let job = this.#waiting.shift(); job; job = this.#waiting.shift()) {
      if (job.expiresAt < this.now()) job.expire()
      else await job.run()
    }
    this.#running = false
  }
}
