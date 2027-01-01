import { resolve } from 'node:path'
import { applyAliases, loadAliases } from '../wiki/aliases.js'
import { parseWikiDirectory } from '../wiki/parser.js'
import type { WikiProduct } from '../wiki/products.js'
import { WikiSearchEngine } from './hybrid.js'
import { LexicalIndex } from './lexical.js'
import { LocalSemanticIndex, type EmbeddingGemmaModel } from './semantic.js'

export interface CreateSearchEngineOptions {
  product: WikiProduct
  wikiDirectory: string
  embeddingCacheFile: string
  /** Shared by every wiki. Null means keyword search only. */
  embeddingModel: EmbeddingGemmaModel | null
}

export interface CreatedSearchEngine {
  engine: WikiSearchEngine
  chunkCount: number
  semanticEnabled: boolean
}

export async function createSearchEngine(
  options: CreateSearchEngineOptions,
): Promise<CreatedSearchEngine> {
  const [parsedChunks, aliases] = await Promise.all([
    parseWikiDirectory(options.wikiDirectory, { baseUrl: options.product.baseUrl }),
    loadAliases(resolve(options.product.aliasesFile)),
  ])
  const chunks = applyAliases(parsedChunks, aliases)
  const lexicalIndex = new LexicalIndex(chunks, options.product.name)

  if (options.embeddingModel) {
    try {
      const semanticIndex = await LocalSemanticIndex.build({
        chunks,
        embeddingModel: options.embeddingModel,
        cacheFile: options.embeddingCacheFile,
      })
      return {
        engine: new WikiSearchEngine(lexicalIndex, semanticIndex),
        chunkCount: chunks.length,
        semanticEnabled: true,
      }
    } catch (error) {
      console.error(
        `${options.product.label} semantic search could not start; continuing with lexical search.`,
        error,
      )
    }
  }
  return {
    engine: new WikiSearchEngine(lexicalIndex),
    chunkCount: chunks.length,
    semanticEnabled: false,
  }
}
