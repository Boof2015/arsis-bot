import { MaintenanceMode } from './app/maintenanceMode.js'
import { WikiLibrary } from './app/wikiLibrary.js'
import { loadConfig, loadLocalEnvironment } from './config.js'
import { startDiscordBot } from './discord/bot.js'

loadLocalEnvironment()
const config = loadConfig({ requireDiscord: true })
const library = new WikiLibrary(config)
const maintenanceMode = await MaintenanceMode.open(config.botStateFile)

console.info('Preparing the Wiki indexes...')
await library.start()
const client = await startDiscordBot(config, library, maintenanceMode)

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
