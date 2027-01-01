import OpusScript from 'opusscript'
import { PAUSE_MILLISECONDS, Segmenter } from './segmenter.js'
import { SAMPLE_RATE, type SpeechProbability } from './vad.js'

/** Packets come every 20 ms. A longer gap is a pause, because Discord doesn't send silence. */
const GAP_MILLISECONDS = 100

/** Turns one person's packets from Discord into the things they said. */
export class Speaker {
  /** Opus can decode straight to what the speech models expect. */
  readonly #decoder = new OpusScript(SAMPLE_RATE, 1, OpusScript.Application.VOIP)
  readonly #segmenter: Segmenter
  #lastPacketAt = 0
  #silence: NodeJS.Timeout | undefined

  constructor(probability: SpeechProbability, onUtterance: (samples: Float32Array) => void) {
    this.#segmenter = new Segmenter(probability, onUtterance)
  }

  #decode(packet: Buffer): Float32Array | null {
    try {
      const pcm = this.#decoder.decode(packet)
      return Float32Array.from(
        { length: pcm.length >> 1 }, (_, index) => pcm.readInt16LE(index * 2) / 32_768,
      )
    } catch {
      // Damaged on the way, or not decrypted yet just after someone joined.
      return null
    }
  }

  hear(packet: Buffer): void {
    const samples = this.#decode(packet)
    if (!samples) return
    const now = Date.now()
    const gap = now - this.#lastPacketAt
    if (gap > GAP_MILLISECONDS && gap < PAUSE_MILLISECONDS) {
      void this.#segmenter.add(new Float32Array(Math.round(gap / 1_000 * SAMPLE_RATE)))
    }
    this.#lastPacketAt = now
    void this.#segmenter.add(samples)
    clearTimeout(this.#silence)
    this.#silence = setTimeout(() => void this.#segmenter.end(), PAUSE_MILLISECONDS)
  }

  /** Call once they leave. The decoder's memory isn't freed on its own. */
  stop(): void {
    clearTimeout(this.#silence)
    this.#decoder.delete()
  }
}
