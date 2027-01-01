import type { BotConfig } from '../config.js'
import { combineAnswers, type RoutedSearchResponse } from '../search/combine.js'
import { EmbeddingGemmaModel } from '../search/semantic.js'
import { WIKI_PRODUCTS, wikiNamedIn, type WikiId, type WikiProduct } from '../wiki/products.js'
import { WikiService, type WikiServiceStatus } from './wikiService.js'

export interface WikiLibraryStatus extends WikiServiceStatus {
  wiki: WikiProduct
}

/** Every wiki the bot knows, sharing one loaded embedding model. */
export class WikiLibrary {
  readonly #services: readonly WikiService[]
  #refreshPromise: Promise<void> | null = null
  #refreshIsForced = false
  #timer: NodeJS.Timeout | null = null

  constructor(private readonly config: BotConfig) {
    const embeddingModel = config.semanticEnabled
      ? new EmbeddingGemmaModel(config.modelCacheDirectory)
      : null
    this.#services = WIKI_PRODUCTS.map(
      (product) => new WikiService(product, config, embeddingModel),
    )
  }

  status(): WikiLibraryStatus[] {
    return this.#services.map((service) => ({ wiki: service.product, ...service.status() }))
  }

  /** A wiki that fails here is retried on every poll, so it doesn't stop the bot. */
  async start(): Promise<void> {
    await this.refresh(true).catch(() => {
      console.error('Starting without every wiki; the next poll will try again.')
    })
    this.#timer = setInterval(() => {
      void this.refresh(false).catch((error) => {
        console.error('Periodic Wiki refresh failed; keeping the previous index.', error)
      })
    }, this.config.wikiPollMilliseconds)
    this.#timer.unref()
  }

  stop(): void {
    if (this.#timer) clearInterval(this.#timer)
    this.#timer = null
  }

  async refresh(force: boolean): Promise<void> {
    while (this.#refreshPromise) {
      if (!force || this.#refreshIsForced) return this.#refreshPromise
      // A forced refresh must not settle for a routine check already running.
      await this.#refreshPromise.catch(() => undefined)
    }
    this.#refreshIsForced = force
    this.#refreshPromise = this.#refreshAll(force).finally(() => {
      this.#refreshPromise = null
    })
    return this.#refreshPromise
  }

  /** One wiki at a time: indexing already uses every core it is given. */
  async #refreshAll(force: boolean): Promise<void> {
    const failures: unknown[] = []
    for (const service of this.#services) {
      try {
        await service.refresh(force)
      } catch (error) {
        console.error(`${service.product.label} refresh failed.`, error)
        failures.push(error)
      }
    }
    if (failures.length > 0) throw new AggregateError(failures, 'Some wikis could not be refreshed.')
  }

  /**
   * Searches one wiki when `wikiId` is given or the question names one,
   * and otherwise ranks the sections of every wiki together.
   */
  async search(query: string, limit = 3, wikiId?: WikiId | null): Promise<RoutedSearchResponse> {
    const target = wikiId ?? wikiNamedIn(query)
    const services = target
      ? this.#services.filter((service) => service.product.id === target)
      : this.#services.filter((service) => service.ready)
    if (services.length === 0) throw new Error('No Wiki index is ready.')
    const answers = await Promise.all(services.map(async (service) => ({
      wiki: service.product,
      response: await service.search(query, limit),
      semantic: service.status().semanticEnabled,
    })))
    return combineAnswers(query, answers, limit)
  }
}
