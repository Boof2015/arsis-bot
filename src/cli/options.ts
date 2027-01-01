import { WikiLibrary } from '../app/wikiLibrary.js'
import { loadConfig, loadLocalEnvironment } from '../config.js'
import { isWikiId, type WikiId } from '../wiki/products.js'

export function wikiArgument(): WikiId | null {
  const value = process.argv.find((argument) => argument.startsWith('--wiki='))?.slice('--wiki='.length)
  if (value === undefined) return null
  if (!isWikiId(value)) throw new Error(`Unknown wiki "${value}". Use astra or prism.`)
  return value
}

/** Opens the Wikis as they are on disk, without pulling. Nothing falls back silently. */
export async function openLibrary(semanticEnabled: boolean): Promise<WikiLibrary> {
  loadLocalEnvironment()
  const config = loadConfig({ requireDiscord: false })
  const library = new WikiLibrary({ ...config, wikiSyncEnabled: false, semanticEnabled })
  await library.refresh(true)
  if (semanticEnabled && library.status().some((status) => !status.semanticEnabled)) {
    throw new Error('Semantic search could not start; the lexical fallback is not a valid result.')
  }
  return library
}
