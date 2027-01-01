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

/** Turns a Discord client locale such as pt-BR into a language code. */
export function languageFromLocale(locale: string): LanguageCode {
  return locale === 'zh-TW' ? locale : locale.split('-', 1)[0]!.toLowerCase()
}

