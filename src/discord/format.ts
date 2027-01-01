export function discordTimestamp(value: Date, style: 'f' | 'R' = 'f'): string {
  return `<t:${Math.floor(value.getTime() / 1_000)}:${style}>`
}
