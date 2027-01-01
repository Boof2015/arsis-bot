import type { WikiProduct } from '../wiki/products.js'
import { classifyConfidence } from './hybrid.js'
import type { RankedWikiResult, SearchConfidence, WikiSearchResponse } from './types.js'

export interface WikiAnswer {
  wiki: WikiProduct
  response: WikiSearchResponse
  semantic: boolean
}

export interface RoutedResult extends RankedWikiResult {
  wiki: WikiProduct
}

export interface RoutedSearchResponse {
  query: string
  confidence: SearchConfidence
  results: RoutedResult[]
}

/**
 * Merges answers from several wikis into one ranking. Scores are comparable
 * because every wiki is ranked by the same embedding model. Keyword-only scores
 * are on another scale, so those results go after any semantic ones.
 */
export function combineAnswers(
  query: string,
  answers: readonly WikiAnswer[],
  limit: number,
): RoutedSearchResponse {
  const ranked = answers
    .flatMap(({ wiki, response, semantic }) => (
      response.results.map((result) => ({ semantic, result: { ...result, wiki } }))
    ))
    .sort((left, right) => (
      Number(right.semantic) - Number(left.semantic) || right.result.score - left.result.score
    ))
    .slice(0, Math.max(0, limit))
  const results = ranked.map(({ result }) => result)

  const answered = answers.filter(({ response }) => response.results.length > 0)
  const only = answered.length === 1 ? answered[0] : undefined
  return {
    query: query.trim(),
    confidence: only
      ? only.response.confidence
      : classifyConfidence(results, ranked[0]?.semantic ?? false),
    results,
  }
}
