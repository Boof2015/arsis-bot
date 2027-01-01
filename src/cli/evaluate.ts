import { resolve } from 'node:path'
import { loadEvaluationQueries } from '../evaluation/cases.js'
import { scoreQuery, type QueryScore } from '../evaluation/score.js'
import { WIKI_PRODUCTS, wikiNamedIn, type WikiId } from '../wiki/products.js'
import { openLibrary, wikiArgument } from './options.js'

/** The lowest rates that still pass. */
interface Floor {
  topOne: number
  topThree: number
  pageTopOne: number
  pageTopThree: number
  rejected: number
  rightWiki?: number
}

interface Scored {
  score: QueryScore
  unrelated: boolean
  namesWiki: boolean
}

/** One Wiki chosen, as /wiki does. Carried over from the separate bots. */
const SEMANTIC_FLOOR: Floor = {
  topOne: 0.6, topThree: 0.8, pageTopOne: 0.82, pageTopThree: 0.94, rejected: 1,
}
const LEXICAL_FLOORS: Record<WikiId, Floor> = {
  astra: { topOne: 0.4, topThree: 0.55, pageTopOne: 0.67, pageTopThree: 0.79, rejected: 0.9 },
  prism: { topOne: 0.7, topThree: 0.85, pageTopOne: 0.8, pageTopThree: 0.9, rejected: 1 },
}
/**
 * Both Wikis searched, as a mention does. Harder, because the questions were
 * written for one Wiki and many fit both. Set just under the rates measured on
 * 2027-01-01. Keyword search alone has no floor here, as it is only a fallback.
 */
const SEMANTIC_COMBINED_FLOOR: Floor = {
  topOne: 0.58, topThree: 0.77, pageTopOne: 0.78, pageTopThree: 0.9, rejected: 1, rightWiki: 0.92,
}

const semantic = process.argv.includes('--semantic')
const summaryOnly = process.argv.includes('--summary-only')
const onlyWiki = wikiArgument()
const library = await openLibrary(semantic)
let passed = true

function report(
  title: string,
  scored: readonly Scored[],
  floor: Floor | null,
  bothSearched: boolean,
): void {
  const unrelated = scored.filter((entry) => entry.unrelated)
  const unnamed = scored.filter((entry) => !entry.unrelated && !entry.namesWiki)
  // Unrelated questions count toward every rate, as they did in the separate bots.
  const rows: Array<[string, keyof Floor, readonly Scored[], keyof QueryScore]> = [
    ['Section at top 1', 'topOne', scored, 'topOne'],
    ['Section in top 3', 'topThree', scored, 'topThree'],
    ['Page at top 1', 'pageTopOne', scored, 'pageTopOne'],
    ['Page in top 3', 'pageTopThree', scored, 'pageTopThree'],
    ['Unrelated rejected', 'rejected', unrelated, 'topOne'],
  ]
  if (bothSearched) rows.push(['Right Wiki, if not named', 'rightWiki', unnamed, 'wiki'])
  console.info(`\n${title}`)
  for (const [label, key, entries, measure] of rows) {
    const hits = entries.filter((entry) => entry.score[measure]).length
    const rate = entries.length > 0 ? hits / entries.length : 1
    const minimum = floor?.[key]
    const ok = minimum === undefined || rate >= minimum
    passed &&= ok
    console.info(
      `  ${label.padEnd(25)} ${`${hits}/${entries.length}`.padEnd(10)} ${(100 * rate).toFixed(1)}%`
      + `${minimum === undefined ? '' : ` (floor ${(100 * minimum).toFixed(0)}%)`}${ok ? '' : ' FAIL'}`,
    )
  }
}

for (const product of WIKI_PRODUCTS) {
  if (onlyWiki && product.id !== onlyWiki) continue
  const chosen: Scored[] = []
  const combined: Scored[] = []
  for (const { query, expected, intent } of await loadEvaluationQueries(resolve(`./test/queries-${product.id}`))) {
    // Back to back, so the model embeds each question only once.
    for (const [mode, target, scored] of [
      ['chosen', product.id, chosen],
      ['both', null, combined],
    ] as const) {
      const response = await library.search(query, 3, target)
      const results = response.results.map(({ wiki, chunk }) => ({ wiki: wiki.id, id: chunk.id }))
      const score = scoreQuery(results, product.id, expected)
      scored.push({ score, unrelated: expected.length === 0, namesWiki: wikiNamedIn(query) !== null })
      if (!summaryOnly && !score.topOne) {
        console.info(`${score.topThree ? '~' : '✗'} ${mode} [${product.id}:${intent}] ${query}`)
        console.info(`  expected: ${expected.join(' OR ') || '(no result)'}`)
        console.info(`  received: ${results.map(({ wiki, id }) => `${wiki}:${id}`).join(', ') || '(none)'}`)
      }
    }
  }
  const mode = semantic ? 'hybrid' : 'keywords only'
  report(
    `${product.label}, chosen (${mode})`, chosen,
    semantic ? SEMANTIC_FLOOR : LEXICAL_FLOORS[product.id], false,
  )
  report(
    `${product.label}, both searched (${mode})`, combined,
    semantic ? SEMANTIC_COMBINED_FLOOR : null, true,
  )
}
console.info(`\n${passed ? 'pass' : 'FAIL'}`)
if (!passed) process.exitCode = 1
