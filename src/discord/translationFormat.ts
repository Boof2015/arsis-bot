import { ENGLISH, languageName, nativeLanguageName } from '../translation/languages.js'
import type { TranslatedText } from '../translation/conversation.js'

const MESSAGE_LIMIT = 2_000
/** The link is on the arrow. The first posts had it on the label, and those still count. */
const LINKED_LABEL = /^-# (?:↳ )?\[[^\]\n]+\]\(https:\/\/discord\.com\/channels\/\d+\/\d+\/(\d+)\)[^\n]*\n> /

function shorten(text: string, limit: number): string {
  return text.length <= limit ? text : `${text.slice(0, limit - 1).trimEnd()}…`
}

function quote(text: string, icon: string | null): string {
  return (icon ? `${icon} ${text}` : text).replace(/^/gm, '> ')
}

/** A small grey label over quoted text. Its arrow links to the message it translates. */
export function formatTranslations(
  translations: readonly TranslatedText[],
  { link, icon = null }: { link?: string; icon?: string | null } = {},
): string {
  const budget = Math.floor(MESSAGE_LIMIT / translations.length) - 1
  return translations.map(({ from, to, text }) => {
    // Each label is for whoever reads that translation, so a Polish one just says "polski".
    const label = to === ENGLISH ? `Translation from ${languageName(from)}` : nativeLanguageName(to)
    const heading = `-# ${link ? `[↳](${link})` : '↳'} ${label}\n`
    return heading + shorten(quote(text, icon), budget - heading.length)
  }).join('\n')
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
