import assert from 'node:assert/strict'
import test from 'node:test'
import { isWikiId, wikiNamedIn } from '../src/wiki/products.js'

test('finds the one Wiki a question names', () => {
  assert.equal(wikiNamedIn('how do I install Prism?'), 'prism')
  assert.equal(wikiNamedIn('ASTRA keeps skipping'), 'astra')
  assert.equal(wikiNamedIn("where are astra's playlists"), 'astra')
})

test('leaves the Wiki open when a question names both, neither, or a longer word', () => {
  assert.equal(wikiNamedIn('send Astra into Prism'), null)
  assert.equal(wikiNamedIn('why is it so quiet'), null)
  assert.equal(wikiNamedIn('a prismatic astral theme'), null)
})

test('recognizes only known Wiki ids', () => {
  assert.equal(isWikiId('astra'), true)
  assert.equal(isWikiId('signal'), false)
  assert.equal(isWikiId(null), false)
})
