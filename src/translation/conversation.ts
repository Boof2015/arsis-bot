import type { LanguageDetector } from './detect.js'
import { ENGLISH, type LanguageCode } from './languages.js'
import type { Translator } from './translator.js'

export interface WrittenText {
  text: string
  /** Who wrote it, when that's known. */
  writer?: string
}

export interface ChatMessage extends WrittenText {
  id: string
  /** What this replies to. For a reply to a translation, the message that was translated. */
  replied(): Promise<WrittenText | null>
}

export interface TranslatedText {
  from: LanguageCode
  to: LanguageCode
  text: string
}

/** Where translations of one message go. */
export interface TranslationPost {
  /** Creates the post, or replaces what it says. */
  show(translations: readonly TranslatedText[]): Promise<void>
  /** Does nothing when there is no post. */
  remove(): Promise<void>
}

/**
 * Decides which languages a message is needed in:
 * - English, unless it's already in English.
 * - The language of the person it replies to, when that isn't English.
 */
export class ConversationTranslator {
  /** The newest version of each message in progress, so older work is thrown away. */
  readonly #versions = new Map<string, symbol>()

  constructor(
    private readonly detector: LanguageDetector,
    private readonly translator: Translator,
  ) {}

  async #targets(message: ChatMessage, from: LanguageCode): Promise<LanguageCode[]> {
    const targets = from === ENGLISH ? [] : [ENGLISH]
    const replied = await message.replied()
    const repliedLanguage = replied ? await this.detector.detect(replied.text, replied.writer) : null
    if (repliedLanguage && repliedLanguage !== ENGLISH && repliedLanguage !== from) {
      targets.push(repliedLanguage)
    }
    return targets
  }

  async #translations(message: ChatMessage, isCurrent: () => boolean): Promise<TranslatedText[]> {
    const from = await this.detector.detect(message.text, message.writer)
    if (!from) return []
    const translations: TranslatedText[] = []
    for (const to of await this.#targets(message, from)) {
      if (!isCurrent()) break
      const text = await this.translator.translate(message.text, from, to)
      if (text) translations.push({ from, to, text })
    }
    return translations
  }

  async #update(message: ChatMessage, post: TranslationPost, isEdit: boolean): Promise<void> {
    const version = Symbol(message.id)
    this.#versions.set(message.id, version)
    const isCurrent = () => this.#versions.get(message.id) === version
    try {
      const translations = await this.#translations(message, isCurrent)
      if (!isCurrent()) return
      if (translations.length > 0) await post.show(translations)
      else if (isEdit) await post.remove()
      // Deleted while the post was being sent.
      if (!isCurrent() && !this.#versions.has(message.id)) await post.remove()
    } finally {
      if (isCurrent()) this.#versions.delete(message.id)
    }
  }

  created(message: ChatMessage, post: TranslationPost): Promise<void> {
    return this.#update(message, post, false)
  }

  edited(message: ChatMessage, post: TranslationPost): Promise<void> {
    return this.#update(message, post, true)
  }

  async deleted(messageId: string, post: TranslationPost): Promise<void> {
    this.#versions.delete(messageId)
    await post.remove()
  }
}
