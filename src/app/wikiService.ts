import { join } from 'node:path'
import type { BotConfig } from '../config.js'
import { createSearchEngine } from '../search/createEngine.js'
import type { WikiSearchEngine } from '../search/hybrid.js'
import type { EmbeddingGemmaModel } from '../search/semantic.js'
import type { WikiSearchResponse } from '../search/types.js'
import type { WikiProduct } from '../wiki/products.js'
import { WikiRepository } from '../wiki/repository.js'

export interface WikiServiceStatus {
  commit: string | null
  chunkCount: number
  semanticEnabled: boolean
  refreshedAt: Date | null
}

/** One wiki's clone and live search index. */
export class WikiService {
  readonly #repository: WikiRepository
  #engine: WikiSearchEngine | null = null
  #status: WikiServiceStatus = {
    commit: null,
    chunkCount: 0,
    semanticEnabled: false,
    refreshedAt: null,
  }

  constructor(
    readonly product: WikiProduct,
    private readonly config: BotConfig,
    private readonly embeddingModel: EmbeddingGemmaModel | null,
  ) {
    this.#repository = new WikiRepository(
      config.wikiDirectories[product.id],
      product.remoteUrl,
      config.wikiSyncEnabled,
    )
  }

  get ready(): boolean {
    return this.#engine !== null
  }

  status(): WikiServiceStatus {
    return { ...this.#status }
  }

  async refresh(force: boolean): Promise<void> {
    const sync = await this.#repository.sync()
    // Compared with the indexed commit, not sync.changed, so a pull whose index
    // build failed is tried again on the next poll.
    if (!force && this.#engine && sync.commit === this.#status.commit) return

    const created = await createSearchEngine({
      product: this.product,
      wikiDirectory: this.config.wikiDirectories[this.product.id],
      embeddingCacheFile: join(this.config.embeddingCacheDirectory, `${this.product.id}.json`),
      embeddingModel: this.embeddingModel,
    })

    this.#engine = created.engine
    this.#status = {
      commit: sync.commit,
      chunkCount: created.chunkCount,
      semanticEnabled: created.semanticEnabled,
      refreshedAt: new Date(),
    }
    console.info(
      `${this.product.label} index ready: ${created.chunkCount} sections, `
      + `${created.semanticEnabled ? 'hybrid' : 'lexical-only'} search, commit ${sync.commit}.`,
    )
  }

  async search(query: string, limit = 3): Promise<WikiSearchResponse> {
    if (!this.#engine) throw new Error(`The ${this.product.label} index is not ready.`)
    return this.#engine.search(query, limit)
  }
}
