import type { RankedWikiResult, SearchConfidence, WikiSearchResponse } from '../src/search/types.js'
import { WIKI_PRODUCTS, type WikiProduct } from '../src/wiki/products.js'
import type { WikiChunk } from '../src/wiki/types.js'

export const ASTRA: WikiProduct = WIKI_PRODUCTS.find(({ id }) => id === 'astra')!
export const PRISM: WikiProduct = WIKI_PRODUCTS.find(({ id }) => id === 'prism')!

export function rankedResult(
  chunk: Partial<WikiChunk> = {},
  ranking: Partial<Omit<RankedWikiResult, 'chunk'>> = {},
): RankedWikiResult {
  return {
    chunk: {
      id: 'Audio-Output#format-changes',
      pageSlug: 'Audio-Output',
      pageTitle: 'Audio Output and Bit-Perfect Playback',
      heading: 'Format changes and device support',
      headingPath: ['Audio Output and Bit-Perfect Playback', 'Format changes and device support'],
      level: 2,
      anchor: 'format-changes',
      text: [
        'Exclusive playback requires a compatible output device.',
        'Astra changes the DAC sample rate automatically to match each track.',
        'This avoids unnecessary resampling during playback.',
        'A final unrelated sentence should not be included.',
      ].join(' '),
      excerpt: 'Exclusive playback requires a compatible output device.',
      url: 'https://example.test/wiki/Audio-Output#format-changes',
      sourcePath: 'Audio-Output.md',
      contentHash: 'audio-output',
      aliases: [],
      ...chunk,
    },
    score: 0.8,
    lexicalRank: 1,
    lexicalScore: 1,
    semanticRank: 1,
    semanticSimilarity: 0.8,
    exactBoost: 0,
    queryTokenCount: 3,
    matchedQueryTokenCount: 2,
    matchedMetadataTokenCount: 1,
    ...ranking,
  }
}

export function answerOf(
  results: RankedWikiResult[],
  confidence: SearchConfidence = 'medium',
): WikiSearchResponse {
  return { query: 'question', confidence, results }
}
