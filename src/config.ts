import { resolve } from 'node:path'
import type { WikiId } from './wiki/products.js'

export interface BotConfig {
  discordToken: string
  discordGuildId: string | null
  wikiDirectories: Record<WikiId, string>
  wikiSyncEnabled: boolean
  wikiPollMilliseconds: number
  semanticEnabled: boolean
  modelCacheDirectory: string
  embeddingCacheDirectory: string
  botStateFile: string
  /** Where llama-server runs. Null turns translation off. */
  translationModelUrl: string | null
  /** Where the speech model runs. Null turns voice translation off. */
  speechModelUrl: string | null
  translationSettingsFile: string
}

function booleanFromEnvironment(name: string, fallback: boolean): boolean {
  const value = process.env[name]?.trim().toLocaleLowerCase()
  if (!value) return fallback
  if (['1', 'true', 'yes', 'on'].includes(value)) return true
  if (['0', 'false', 'no', 'off'].includes(value)) return false
  throw new Error(`${name} must be true or false.`)
}

function positiveNumberFromEnvironment(name: string, fallback: number): number {
  const value = process.env[name]?.trim()
  if (!value) return fallback
  const parsed = Number(value)
  if (!Number.isFinite(parsed) || parsed <= 0) throw new Error(`${name} must be a positive number.`)
  return parsed
}

function requiredEnvironmentValue(name: string, required: boolean): string {
  const value = process.env[name]?.trim() ?? ''
  if (required && !value) throw new Error(`${name} is required.`)
  return value
}

function pathFromEnvironment(name: string, fallback: string): string {
  return resolve(process.env[name]?.trim() || fallback)
}

export function loadLocalEnvironment(): void {
  try {
    process.loadEnvFile('.env')
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
  }
}

export function loadConfig(options: { requireDiscord?: boolean } = {}): BotConfig {
  const requireDiscord = options.requireDiscord ?? true
  const pollMinutes = positiveNumberFromEnvironment('WIKI_POLL_MINUTES', 5)
  return {
    discordToken: requiredEnvironmentValue('DISCORD_TOKEN', requireDiscord),
    discordGuildId: process.env.DISCORD_GUILD_ID?.trim() || null,
    wikiDirectories: {
      astra: pathFromEnvironment('ASTRA_WIKI_DIRECTORY', './data/wikis/astra'),
      prism: pathFromEnvironment('PRISM_WIKI_DIRECTORY', './data/wikis/prism'),
    },
    wikiSyncEnabled: booleanFromEnvironment('WIKI_SYNC_ENABLED', true),
    wikiPollMilliseconds: Math.max(60_000, pollMinutes * 60_000),
    semanticEnabled: booleanFromEnvironment('SEMANTIC_SEARCH_ENABLED', true),
    modelCacheDirectory: pathFromEnvironment('MODEL_CACHE_DIRECTORY', './data/model-cache'),
    embeddingCacheDirectory: pathFromEnvironment('EMBEDDING_CACHE_DIRECTORY', './data/embeddings'),
    botStateFile: pathFromEnvironment('BOT_STATE_FILE', './data/bot-state.json'),
    translationModelUrl: process.env.TRANSLATION_MODEL_URL?.trim() || null,
    speechModelUrl: process.env.SPEECH_MODEL_URL?.trim() || null,
    translationSettingsFile: pathFromEnvironment(
      'TRANSLATION_SETTINGS_FILE', './data/translation.json',
    ),
  }
}
