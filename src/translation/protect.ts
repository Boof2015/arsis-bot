/**
 * Code, emoji, mentions, slash commands, timestamps and links. Gemma sees a
 * short marker for each one instead: it can't alter them, and the long IDs
 * in them would take most of the time.
 */
const DISCORD_TOKEN = /```[\s\S]*?```|`[^`\n]+`|<a?:\w+:\d+>|<@[!&]?\d+>|<#\d+>|<\/[^:>\n]+:\d+>|<t:-?\d+(?::\w)?>|<https?:\/\/[^\s>]+>|https?:\/\/[^\s<>]+/gu

export interface ProtectedText {
  text: string
  restore(translated: string): string
}

export function protect(source: string): ProtectedText {
  // Someone may have typed "<1>" themselves, so start above any number in use.
  const used = [...source.matchAll(/<(\d{1,6})>/g)].map((match) => Number(match[1]))
  const first = Math.max(0, ...used) + 1
  const tokens: string[] = []
  const text = source.replace(DISCORD_TOKEN, (token) => {
    tokens.push(token)
    return `<${first + tokens.length - 1}>`
  })
  return {
    text,
    restore: (translated) => translated.replace(/<(\d{1,6})>/g, (marker, number: string) => {
      const index = Number(number) - first
      if (index < 0) return marker
      return tokens[index] ?? ''
    }),
  }
}

/** Only the words people wrote, for judging the language. */
export function wordsOf(source: string): string {
  return source
    .replace(DISCORD_TOKEN, ' ')
    .replace(/[^\p{L}\p{M}\s'’]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}
