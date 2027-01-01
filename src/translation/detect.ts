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

export interface LanguageGuess {
  /** Best first. */
  eld: LanguageCode[]
  fasttext: LanguageCode | null
}

export type GuessLanguage = (words: string) => Promise<LanguageGuess>

export interface LanguageDetector {
  /** Null when there is nothing to translate, such as an emoji or laughter. */
  detect(text: string): Promise<LanguageCode | null>
}

/** Two small detectors that take well under a millisecond and fail differently. */
export async function loadGuesser(): Promise<GuessLanguage> {
  const fasttext = await getLIDModel()
  await fasttext.load()
  return async (words) => ({
    eld: Object.entries(eld.detect(words).getScores())
      .sort(([, left], [, right]) => right - left)
      .map(([code]) => code),
    fasttext: (await fasttext.identify(words)).alpha2 ?? null,
  })
}

/** Scripts used by one language, near enough. */
function languageOfScript(words: string): LanguageCode | null {
  if (/[\p{sc=Hiragana}\p{sc=Katakana}]/u.test(words)) return 'ja'
  if (/\p{sc=Hangul}/u.test(words)) return 'ko'
  if (/\p{sc=Han}/u.test(words)) return 'zh'
  if (/\p{sc=Thai}/u.test(words)) return 'th'
  return null
}

/** Trusts the detectors when they agree, and asks the model only when they don't. */
export class CascadeDetector implements LanguageDetector {
  constructor(
    private readonly guess: GuessLanguage,
    private readonly model: ChatModel,
    private readonly queue = new WorkQueue(),
  ) {}

  async detect(text: string): Promise<LanguageCode | null> {
    const words = wordsOf(text)
    if (!words || LAUGHTER.test(words)) return null
    const scriptLanguage = languageOfScript(words)
    if (scriptLanguage) return scriptLanguage

    const { eld: ranked, fasttext } = await this.guess(words)
    if (ranked[0] && ranked[0] === fasttext) return fasttext
    const canBeEnglish = /\p{sc=Latin}/u.test(words)
    const choices = [...new Set([...(canBeEnglish ? [ENGLISH] : []), fasttext, ...ranked.slice(0, 3)])]
      .filter((code): code is LanguageCode => code !== null && /^[a-z]{2}$/.test(code))
    if (choices.length < 2) return choices[0] ?? null
    return this.queue.add(() => this.model.complete({
      system: ARBITER_SYSTEM,
      user: `Message: "${words.slice(0, 300)}"\n`
        + `Choices: ${choices.map((code) => `${code} (${languageName(code)})`).join(', ')}`,
      maxTokens: 6,
      choices,
      slot: 0,
    }))
  }
}
