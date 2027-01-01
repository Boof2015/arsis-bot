import { eld } from 'eld/large'
import { getLIDModel } from 'fasttext.wasm.js'
import { ENGLISH, languageName, type LanguageCode } from './languages.js'
import type { ChatModel } from './model.js'
import { wordsOf } from './protect.js'
import { WorkQueue } from './queue.js'

/** Laughter reads the same to everyone, so it isn't worth a translation. */
const LAUGHTER = new RegExp(`^(?:${[
  // Typed.
  'k{2,}|(?:j[aeiou]){2,}j?|(?:wk){2,}w?|(?:rs){2,}|ㅋ+|ㅎ+|ㅠ+|w+|草+|5{3,}|mdr+|pt?dr+|lo+l+|lma+o+|lmfa+o+|x+d+',
  // Written out, which is also how the speech model spells it. Two kana alone can be a word: はは is "mother".
  'a*(?:h[aeiou]+\\s?){2,}h?|哈+|ха(?:ха)+|(?:χ[αεο]){2,}|ه{2,}|[하헤히호흐]{2,}',
  '[あアえエうウ][はハへヘふフ]{2,}[っッー]*|(?:[はハ]{3,}|[へヘ]{3,}|[ふフ]{3,}|[ひヒ]{3,})[っッー]*',
].join('|')})$`, 'iu')

const ARBITER_SYSTEM = 'You identify the language of short Discord chat messages, including internet slang, '
  + 'abbreviations and typos. Names, code and titles on their own count as English. '
  + 'Answer with the language code only.'

/** The detectors can agree on the wrong language, but so far only in messages this short. */
const SHORT_WORDS = 3
/** fastText's own sureness, from 0 to 1. Below this, a short message is a toss-up. */
const SURE_ENOUGH = 0.9
const REMEMBER_MILLISECONDS = 24 * 60 * 60 * 1_000
const REMEMBER_WRITERS = 1_000

export interface LanguageGuess {
  /** Best first. */
  eld: LanguageCode[]
  fasttext: LanguageCode | null
  /** How sure fastText is, from 0 to 1. */
  sureness: number
}

export type GuessLanguage = (words: string) => Promise<LanguageGuess>

export interface LanguageDetector {
  /**
   * Null when there is nothing to translate, such as an emoji or laughter.
   * Knowing who wrote it helps with short messages.
   */
  detect(text: string, writer?: string): Promise<LanguageCode | null>
}

/** Two small detectors that take well under a millisecond and fail differently. */
export async function loadGuesser(): Promise<GuessLanguage> {
  const fasttext = await getLIDModel()
  await fasttext.load()
  return async (words) => {
    const { alpha2, possibility } = await fasttext.identify(words)
    return {
      eld: Object.entries(eld.detect(words).getScores())
        .sort(([, left], [, right]) => right - left)
        .map(([code]) => code),
      fasttext: alpha2 ?? null,
      sureness: possibility,
    }
  }
}

/** Scripts used by one language, near enough. */
function languageOfScript(words: string): LanguageCode | null {
  if (/[\p{sc=Hiragana}\p{sc=Katakana}]/u.test(words)) return 'ja'
  if (/\p{sc=Hangul}/u.test(words)) return 'ko'
  if (/\p{sc=Han}/u.test(words)) return 'zh'
  if (/\p{sc=Thai}/u.test(words)) return 'th'
  return null
}

/**
 * Which language besides English each person last wrote in, for a day. Kept in
 * memory only, so a restart forgets it.
 */
class WriterLanguages {
  readonly #writers = new Map<string, { language: LanguageCode; until: number }>()

  constructor(private readonly now: () => number) {}

  of(writer: string): LanguageCode | null {
    const known = this.#writers.get(writer)
    return known && known.until > this.now() ? known.language : null
  }

  learn(writer: string, language: LanguageCode): void {
    this.#writers.delete(writer)
    this.#writers.set(writer, { language, until: this.now() + REMEMBER_MILLISECONDS })
    if (this.#writers.size > REMEMBER_WRITERS) this.#writers.delete(this.#writers.keys().next().value!)
  }
}

/**
 * Trusts the detectors when they agree, and asks the model when they don't. When a
 * short message is a toss-up, the model also hears what its writer usually writes in.
 */
export class CascadeDetector implements LanguageDetector {
  readonly #writers: WriterLanguages

  constructor(
    private readonly guess: GuessLanguage,
    private readonly model: ChatModel,
    private readonly queue = new WorkQueue(),
    now: () => number = Date.now,
  ) {
    this.#writers = new WriterLanguages(now)
  }

  async detect(text: string, writer?: string): Promise<LanguageCode | null> {
    const words = wordsOf(text)
    if (!words || LAUGHTER.test(words)) return null
    const scriptLanguage = languageOfScript(words)
    if (scriptLanguage) return scriptLanguage

    // A letter on its own, such as the "o" left of "o7".
    if (words.length === 1) return null

    const { eld: ranked, fasttext, sureness } = await this.guess(words)
    const length = words.split(' ').length
    const isClear = length > SHORT_WORDS || sureness >= SURE_ENOUGH
    const usual = writer === undefined ? null : this.#writers.of(writer)
    if (ranked[0] && ranked[0] === fasttext && (isClear || !usual || usual === fasttext)) {
      if (writer !== undefined && isClear && length >= SHORT_WORDS && fasttext !== ENGLISH) {
        this.#writers.learn(writer, fasttext)
      }
      return fasttext
    }
    const canBeEnglish = /\p{sc=Latin}/u.test(words)
    const choices = [...new Set([...(canBeEnglish ? [ENGLISH] : []), usual, fasttext, ...ranked.slice(0, 3)])]
      .filter((code): code is LanguageCode => code !== null && /^[a-z]{2}$/.test(code))
    if (choices.length < 2) return choices[0] ?? null
    return this.queue.add(() => this.model.complete({
      system: ARBITER_SYSTEM,
      user: (usual ? `If unsure, the writer's other messages were in ${languageName(usual)}.\n` : '')
        + `Message: "${words.slice(0, 300)}"\n`
        + `Choices: ${choices.map((code) => `${code} (${languageName(code)})`).join(', ')}`,
      maxTokens: 6,
      choices,
      slot: 0,
    }))
  }
}
