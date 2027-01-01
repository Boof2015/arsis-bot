import { MaintenanceMode } from './app/maintenanceMode.js'
import { TranslationSettings } from './app/translationSettings.js'
import { WikiLibrary } from './app/wikiLibrary.js'
import { loadConfig, loadLocalEnvironment } from './config.js'
import { startDiscordBot } from './discord/bot.js'
import { DiscordTranslation } from './discord/translation.js'
import { TranslationPosts } from './discord/translationPosts.js'
import { DiscordVoice } from './discord/voice.js'
import { CascadeDetector, loadGuesser } from './translation/detect.js'
import { LlamaServer } from './translation/model.js'
import { WorkQueue } from './translation/queue.js'
import { GemmaTranslator } from './translation/translator.js'
import { Interpreter } from './voice/interpreter.js'
import { CohereTranscriber } from './voice/transcriber.js'
import { loadVoiceDetector } from './voice/vad.js'

loadLocalEnvironment()
const config = loadConfig({ requireDiscord: true })
const library = new WikiLibrary(config)
const maintenanceMode = await MaintenanceMode.open(config.botStateFile)

interface Translation {
  text: DiscordTranslation
  voice: DiscordVoice | null
}

async function prepareTranslation(modelUrl: string): Promise<Translation> {
  const model = new LlamaServer(modelUrl)
  const queue = new WorkQueue()
  const detector = new CascadeDetector(await loadGuesser(), model, queue)
  const translator = new GemmaTranslator(model, queue)
  const posts = new TranslationPosts()
  const settings = await TranslationSettings.open(config.translationSettingsFile)
  return {
    text: new DiscordTranslation(detector, translator, settings, posts),
    voice: config.speechModelUrl
      ? await prepareVoice(
        new Interpreter(new CohereTranscriber(config.speechModelUrl), detector, translator, queue),
        posts,
        settings,
      )
      : null,
  }
}

/** Everything else still works without voice, so a failed download only turns voice off. */
async function prepareVoice(
  interpreter: Interpreter, posts: TranslationPosts, settings: TranslationSettings,
): Promise<DiscordVoice | null> {
  try {
    return new DiscordVoice(await loadVoiceDetector(config.modelCacheDirectory), interpreter, posts, settings)
  } catch (error) {
    console.error('Voice translation is off: the speech detector didn’t load.', error)
    return null
  }
}
const translation = config.translationModelUrl
  ? await prepareTranslation(config.translationModelUrl)
  : null

console.info('Preparing the Wiki indexes...')
await library.start()
const client = await startDiscordBot(
  config, library, maintenanceMode, translation?.text ?? null, translation?.voice ?? null,
)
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
  translation?.voice?.leaveAll()
  await client.destroy()
}

process.once('SIGINT', () => void shutdown('SIGINT'))
process.once('SIGTERM', () => void shutdown('SIGTERM'))
