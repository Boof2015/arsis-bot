import { SAMPLE_RATE, WINDOW_SAMPLES, type SpeechProbability } from './vad.js'

const windowsIn = (milliseconds: number): number => (
  Math.round(milliseconds / 1_000 * SAMPLE_RATE / WINDOW_SAMPLES)
)

const STARTS_TALKING = 0.5
const KEEPS_TALKING = 0.35
/** Kept from before someone starts, so the first sound isn't cut off. */
const LEAD_IN = windowsIn(300)
const TAIL = windowsIn(200)
/** Silence this long means they're done. */
export const PAUSE_MILLISECONDS = 700
const PAUSE = windowsIn(PAUSE_MILLISECONDS)
/** Someone who keeps going is translated at the next short pause instead. */
const LONG = windowsIn(8_000)
const SHORT_PAUSE = windowsIn(250)
const LONGEST = windowsIn(20_000)
/** Shorter sounds are mostly coughs, clicks and "mm". */
const LEAST_SPEECH = windowsIn(400)

/** Cuts one person's audio into things they said, at the pauses in between. */
export class Segmenter {
  #work: Promise<void> = Promise.resolve()
  #rest = new Float32Array(0)
  #leadIn: Float32Array[] = []
  #current: Float32Array[] = []
  #speech = 0
  #quiet = 0

  constructor(
    private readonly probability: SpeechProbability,
    private readonly onUtterance: (samples: Float32Array) => void,
  ) {}

  /** Windows are judged in order, because the detector remembers the ones before. */
  #then(step: () => void | Promise<void>): Promise<void> {
    this.#work = this.#work.then(step).catch((error) => {
      console.error('Listening for speech failed.', error)
      this.#reset()
    })
    return this.#work
  }

  #reset(): void {
    this.#leadIn = []
    this.#current = []
    this.#speech = 0
    this.#quiet = 0
  }

  #finish(): void {
    const { length } = this.#current
    const windows = this.#current.slice(0, length - Math.max(0, this.#quiet - TAIL))
    const saidSomething = this.#speech >= LEAST_SPEECH
    this.#reset()
    if (!saidSomething) return
    const samples = new Float32Array(windows.length * WINDOW_SAMPLES)
    windows.forEach((window, index) => samples.set(window, index * WINDOW_SAMPLES))
    this.onUtterance(samples)
  }

  async #judge(window: Float32Array): Promise<void> {
    const probability = await this.probability(window)
    if (this.#current.length === 0) {
      this.#leadIn.push(window)
      if (probability < STARTS_TALKING) {
        if (this.#leadIn.length > LEAD_IN) this.#leadIn.shift()
        return
      }
      this.#current = this.#leadIn
      this.#leadIn = []
      this.#speech = 1
      return
    }
    this.#current.push(window)
    if (probability >= KEEPS_TALKING) {
      this.#speech += 1
      this.#quiet = 0
    } else {
      this.#quiet += 1
    }
    const pause = this.#current.length < LONG ? PAUSE : SHORT_PAUSE
    if (this.#quiet >= pause || this.#current.length >= LONGEST) this.#finish()
  }

  add(samples: Float32Array): Promise<void> {
    return this.#then(async () => {
      const all = new Float32Array(this.#rest.length + samples.length)
      all.set(this.#rest)
      all.set(samples, this.#rest.length)
      let start = 0
      for (; start + WINDOW_SAMPLES <= all.length; start += WINDOW_SAMPLES) {
        await this.#judge(all.slice(start, start + WINDOW_SAMPLES))
      }
      this.#rest = all.slice(start)
    })
  }

  /** Nothing more is coming for now, so whatever was said is complete. */
  end(): Promise<void> {
    return this.#then(() => {
      this.#rest = new Float32Array(0)
      this.#finish()
    })
  }
}
