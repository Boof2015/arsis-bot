import type { TranslatedText } from '../translation/conversation.js'
import type { LanguageDetector } from '../translation/detect.js'
import { ENGLISH, type LanguageCode } from '../translation/languages.js'
import { ExpiredError, QueueFullError, type WorkQueue } from '../translation/queue.js'
import type { Translator } from '../translation/translator.js'
import type { Transcriber } from './transcriber.js'
import { SAMPLE_RATE } from './vad.js'

/** The languages Cohere Transcribe 2 knows. */
const SPOKEN_LANGUAGES: ReadonlySet<LanguageCode> = new Set([
  'ar', 'de', 'el', 'en', 'es', 'fr', 'it', 'ja', 'ko', 'nl', 'pl', 'pt', 'vi', 'zh',
])
/**
 * It writes convincing nonsense for any other language, but isn't sure of it. In
 * tests this caught nearly all of that and cost 1% of real speech over 4 seconds.
 */
const SURE_ENOUGH = 0.85
/** Later than this, the conversation has moved on. */
const LATE_MILLISECONDS = 20_000

export interface SpokenTranslation extends TranslatedText {
  /** What was said, in the speaker's own language. */
  spoken: string
}

interface Utterance {
  samples: Float32Array
  endedAt: number
  show(translation: SpokenTranslation): Promise<void>
}

/** Translates what people say into English, in the order they finished saying it. */
export class Interpreter {
  readonly #waiting: Utterance[] = []
  #busy = false

  constructor(
    private readonly transcriber: Transcriber,
    private readonly detector: LanguageDetector,
    private readonly translator: Translator,
    private readonly queue: WorkQueue,
    private readonly now: () => number = Date.now,
  ) {}

  add(samples: Float32Array, show: Utterance['show']): void {
    this.#waiting.push({ samples, endedAt: this.now(), show })
    void this.#drain()
  }

  async #drain(): Promise<void> {
    if (this.#busy) return
    this.#busy = true
    for (let next = this.#waiting.shift(); next; next = this.#waiting.shift()) {
      try {
        await this.#interpret(next)
      } catch (error) {
        if (error instanceof ExpiredError || error instanceof QueueFullError) {
          console.warn(`Skipped translating speech: ${error.message}`)
        } else {
          console.error('Translating speech failed.', error)
        }
      }
    }
    this.#busy = false
  }

  /** The log has what's needed to tune this, but never what was said or by whom. */
  async #interpret({ samples, endedAt, show }: Utterance): Promise<void> {
    const length = `${(samples.length / SAMPLE_RATE).toFixed(1)}s of speech`
    if (this.now() - endedAt > LATE_MILLISECONDS) {
      console.warn(`Skipped ${length}: too much is being said at once.`)
      return
    }
    const { text, sureness } = await this.queue.add(() => this.transcriber.transcribe(samples))
    const sure = `${Math.round(sureness * 100)}% sure`
    if (!text || sureness < SURE_ENOUGH) {
      console.info(`Ignored ${length}, ${text ? sure : 'no words'}.`)
      return
    }
    const language = await this.detector.detect(text)
    if (!language) return
    if (language === ENGLISH) {
      console.info(`Left ${length} alone, ${sure}: it’s English.`)
      return
    }
    if (!SPOKEN_LANGUAGES.has(language)) {
      console.info(`Ignored ${length}, ${sure}: it reads like ${language}.`)
      return
    }
    const translated = await this.translator.translate(text, language, ENGLISH)
    if (!translated) return
    await show({ from: language, to: ENGLISH, text: translated, spoken: text })
    console.info(`Translated ${length} from ${language}, ${sure}, in ${((this.now() - endedAt) / 1_000).toFixed(1)}s.`)
  }
}
