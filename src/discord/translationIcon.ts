import { resolve } from 'node:path'
import type { Client } from 'discord.js'

const NAME = 'translation'

/**
 * The emoji in front of every translation. It belongs to the bot itself, so it
 * works in any server. The first start uploads it, and replacing it on the
 * Emojis page of the Developer Portal changes the icon.
 */
export async function loadTranslationIcon(client: Client<true>): Promise<string> {
  const { emojis } = client.application
  const existing = (await emojis.fetch()).find(({ name }) => name === NAME)
  const icon = existing
    ?? await emojis.create({ name: NAME, attachment: resolve('assets/translation.png') })
  return icon.toString()
}
