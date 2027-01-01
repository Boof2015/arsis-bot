import { ENGLISH, languageName, nativeLanguageName } from '../translation/languages.js'
import type { TranslatedText } from '../translation/conversation.js'

const MESSAGE_LIMIT = 2_000
/** The link is on the arrow. The first posts had it on the label, and those still count. */
const LINKED_LABEL = /^-# (?:↳ )?\[[^\]\n]+\]\(https:\/\/discord\.com\/channels\/\d+\/\d+\/(\d+)\)[^\n]*\n> /

function shorten(text: string, limit: number): string {
  return text.length <= limit ? text : `${text.slice(0, limit - 1).trimEnd()}…`
}

/** A small grey label over quoted text. Its arrow links to the message it translates. */
export function formatTranslations(
  translations: readonly TranslatedText[],
  link?: string,
): string {
  const budget = Math.floor(MESSAGE_LIMIT / translations.length) - 1
  return translations.map(({ language, text }) => {
    const label = language === ENGLISH ? 'Translation' : nativeLanguageName(language)
    const heading = `-# ${link ? `[↳](${link})` : '↳'} ${label}\n`
    return heading + shorten(text.replace(/^/gm, '> '), budget - heading.length)
  }).join('\n')
}

/** Speech has no message to link to, so the label says which language it was in. */
export function formatSpeech({ language, text }: TranslatedText): string {
  const heading = `-# ↳ Translation from ${languageName(language)}\n`
  return heading + shorten(text.replace(/^/gm, '> '), MESSAGE_LIMIT - heading.length)
}

/** The ID of the message that a translation post belongs to. */
export function translatedMessageId(content: string): string | null {
  return LINKED_LABEL.exec(content)?.[1] ?? null
}

/** Discord refuses webhook names that are too long or contain either of these words. */
export function webhookName(...names: readonly string[]): string {
  const allowed = names
    .map((name) => name.trim().slice(0, 80))
    .find((name) => name && !/discord|clyde/i.test(name))
  return allowed ?? 'Translation'
}
