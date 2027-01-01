import { MaintenanceMode } from './app/maintenanceMode.js'
import { TranslationSettings } from './app/translationSettings.js'
import { WikiLibrary } from './app/wikiLibrary.js'
import { loadConfig, loadLocalEnvironment } from './config.js'
import { startDiscordBot } from './discord/bot.js'
import { DiscordTranslation } from './discord/translation.js'
import { CascadeDetector, loadGuesser } from './translation/detect.js'
import { LlamaServer } from './translation/model.js'
import { GemmaTranslator } from './translation/translator.js'

loadLocalEnvironment()
const config = loadConfig({ requireDiscord: true })
const library = new WikiLibrary(config)
const maintenanceMode = await MaintenanceMode.open(config.botStateFile)

async function prepareTranslation(modelUrl: string): Promise<DiscordTranslation> {
  const model = new LlamaServer(modelUrl)
  return new DiscordTranslation(
    new CascadeDetector(await loadGuesser(), model),
    new GemmaTranslator(model),
    await TranslationSettings.open(config.translationSettingsFile),
  )
}
const translation = config.translationModelUrl
  ? await prepareTranslation(config.translationModelUrl)
  : null

console.info('Preparing the Wiki indexes...')
await library.start()
const client = await startDiscordBot(config, library, maintenanceMode, translation)
  .catch((error: unknown) => {
    library.stop()
    if (error instanceof Error && /disallowed intents/i.test(error.message)) {
      throw new Error('Turn on Message Content Intent on the Bot page of the Discord Developer Portal.')
    }
    throw error
  })

let shuttingDown = false
const shutdown = async (signal: string): Promise<void> => {
  if (shuttingDown) return
  shuttingDown = true
  console.info(`Received ${signal}; shutting down.`)
  library.stop()
  await client.destroy()
}

process.once('SIGINT', () => void shutdown('SIGINT'))
process.once('SIGTERM', () => void shutdown('SIGTERM'))
