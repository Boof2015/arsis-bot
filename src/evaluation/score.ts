import type { WikiId } from '../wiki/products.js'

export interface RankedId {
  wiki: WikiId
  id: string
}

export interface QueryScore {
  topOne: boolean
  topThree: boolean
  pageTopOne: boolean
  pageTopThree: boolean
  /** Whether the first result came from the expected wiki. */
  wiki: boolean
}

function pageOf(id: string): string {
  return id.split('#', 1)[0] ?? id
}

/** Scores one query's results. An empty `expected` means nothing should be found. */
export function scoreQuery(
  results: readonly RankedId[],
  expectedWiki: WikiId,
  expected: readonly string[],
): QueryScore {
  if (expected.length === 0) {
    const rejected = results.length === 0
    return {
      topOne: rejected,
      topThree: rejected,
      pageTopOne: rejected,
      pageTopThree: rejected,
      wiki: rejected,
    }
  }
  const pages = new Set(expected.map(pageOf))
  const section = (result: RankedId | undefined): boolean => (
    result?.wiki === expectedWiki && expected.includes(result.id)
  )
  const page = (result: RankedId | undefined): boolean => (
    result?.wiki === expectedWiki && pages.has(pageOf(result.id))
  )
  return {
    topOne: section(results[0]),
    topThree: results.slice(0, 3).some(section),
    pageTopOne: page(results[0]),
    pageTopThree: results.slice(0, 3).some(page),
    wiki: results[0]?.wiki === expectedWiki,
  }
}
