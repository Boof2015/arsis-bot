/** A language code as used here: ISO 639-1, plus zh-TW for Traditional Chinese. */
export type LanguageCode = string

export const ENGLISH: LanguageCode = 'en'

const ENGLISH_NAMES = new Intl.DisplayNames(['en'], { type: 'language' })

/** The name used in prompts, such as "Portuguese". */
export function languageName(code: LanguageCode): string {
  if (code === 'zh-TW') return 'Traditional Chinese'
  return ENGLISH_NAMES.of(code) ?? code
}

/** The name its own speakers use, such as "português". */
export function nativeLanguageName(code: LanguageCode): string {
  return new Intl.DisplayNames([code], { type: 'language' }).of(code) ?? languageName(code)
}

/** Languages that are never written in Latin letters alone. */
const OWN_SCRIPT: Readonly<Record<string, RegExp>> = {
  ar: /\p{sc=Arabic}/u,
  bg: /\p{sc=Cyrillic}/u,
  el: /\p{sc=Greek}/u,
  fa: /\p{sc=Arabic}/u,
  he: /\p{sc=Hebrew}/u,
  hi: /\p{sc=Devanagari}/u,
  ja: /[\p{sc=Hiragana}\p{sc=Katakana}\p{sc=Han}]/u,
  ko: /\p{sc=Hangul}/u,
  ru: /\p{sc=Cyrillic}/u,
  th: /\p{sc=Thai}/u,
  uk: /\p{sc=Cyrillic}/u,
  zh: /\p{sc=Han}/u,
}

/** False when a text can't be in this language, because none of it uses the script. */
export function usesScriptOf(code: LanguageCode, text: string): boolean {
  return OWN_SCRIPT[code.split('-', 1)[0]!]?.test(text) ?? true
}

/** Turns a Discord client locale such as pt-BR into a language code. */
export function languageFromLocale(locale: string): LanguageCode {
  return locale === 'zh-TW' ? locale : locale.split('-', 1)[0]!.toLowerCase()
}

