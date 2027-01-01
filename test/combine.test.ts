import assert from 'node:assert/strict'
import test from 'node:test'
import { combineAnswers } from '../src/search/combine.js'
import { answerOf, ASTRA, PRISM, rankedResult } from './helpers.js'

function scored(id: string, score: number) {
  return rankedResult({ id }, { score, semanticSimilarity: score, lexicalRank: null })
}

test('ranks sections from both Wikis together and keeps track of their source', () => {
  const combined = combineAnswers(' question ', [
    { wiki: ASTRA, response: answerOf([scored('a1', 0.5), scored('a2', 0.3)]), semantic: true },
    { wiki: PRISM, response: answerOf([scored('p1', 0.7), scored('p2', 0.4)]), semantic: true },
  ], 3)

  assert.equal(combined.query, 'question')
  assert.deepEqual(
    combined.results.map(({ wiki, chunk }) => `${wiki.id}:${chunk.id}`),
    ['prism:p1', 'astra:a1', 'prism:p2'],
  )
})

test('is less sure when the two Wikis answer about equally well', () => {
  const clear = combineAnswers('question', [
    { wiki: ASTRA, response: answerOf([scored('a1', 0.4)]), semantic: true },
    { wiki: PRISM, response: answerOf([scored('p1', 0.7)], 'high'), semantic: true },
  ], 3)
  const close = combineAnswers('question', [
    { wiki: ASTRA, response: answerOf([scored('a1', 0.69)], 'high'), semantic: true },
    { wiki: PRISM, response: answerOf([scored('p1', 0.7)], 'high'), semantic: true },
  ], 3)

  assert.equal(clear.confidence, 'high')
  assert.equal(close.confidence, 'medium')
})

test('keeps a single Wiki’s own confidence when the other found nothing', () => {
  const combined = combineAnswers('question', [
    { wiki: ASTRA, response: answerOf([scored('a1', 0.35)], 'medium'), semantic: true },
    { wiki: PRISM, response: answerOf([], 'low'), semantic: true },
  ], 3)

  assert.equal(combined.confidence, 'medium')
  assert.equal(combined.results.length, 1)
})

test('puts keyword-only results after semantic ones, since their scores are not comparable', () => {
  const combined = combineAnswers('question', [
    { wiki: ASTRA, response: answerOf([scored('a1', 14)]), semantic: false },
    { wiki: PRISM, response: answerOf([scored('p1', 0.5)]), semantic: true },
  ], 3)

  assert.deepEqual(combined.results.map(({ chunk }) => chunk.id), ['p1', 'a1'])
})

test('returns nothing when neither Wiki has an answer', () => {
  const combined = combineAnswers('bread', [
    { wiki: ASTRA, response: answerOf([], 'low'), semantic: true },
    { wiki: PRISM, response: answerOf([], 'low'), semantic: true },
  ], 3)

  assert.deepEqual(combined, { query: 'bread', confidence: 'low', results: [] })
})
