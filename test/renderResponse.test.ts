import assert from 'node:assert/strict'
import test from 'node:test'
import { ActionRowBuilder, ButtonBuilder, EmbedBuilder } from 'discord.js'
import { renderWikiResponse } from '../src/discord/renderResponse.js'
import type { RoutedResult, RoutedSearchResponse } from '../src/search/combine.js'
import type { WikiProduct } from '../src/wiki/products.js'
import type { WikiChunk } from '../src/wiki/types.js'
import { ASTRA, PRISM, rankedResult } from './helpers.js'

function from(wiki: WikiProduct, chunk: Partial<WikiChunk> = {}): RoutedResult {
  return { ...rankedResult(chunk), wiki }
}

function rendered(response: RoutedSearchResponse) {
  const output = renderWikiResponse(response)
  const embed = output.embeds?.[0]
  const row = output.components?.[0]
  assert.ok(embed instanceof EmbedBuilder)
  assert.ok(row instanceof ActionRowBuilder)
  const buttons = (row as ActionRowBuilder<ButtonBuilder>).toJSON().components
  return {
    content: output.content,
    embed: embed.toJSON(),
    labels: buttons.map((button) => ('label' in button ? button.label : undefined)),
  }
}

test('renders a compact result with the next-best section as a button', () => {
  const { content, embed, labels } = rendered({
    query: 'why is my sample rate weird',
    confidence: 'medium',
    results: [from(ASTRA), from(ASTRA, { id: 'Queue', pageTitle: 'Queue' })],
  })

  assert.equal(content, 'I think this is the bit you’re after:')
  assert.equal(embed.title, 'Format changes and device support')
  assert.equal(embed.author?.name, 'Astra Wiki › Audio Output and Bit-Perfect Playback')
  assert.match(embed.description ?? '', /^Astra changes the DAC sample rate/)
  assert.ok((embed.description?.length ?? Infinity) <= 300)
  assert.equal(embed.footer?.text, '1 other possible match below.')
  assert.deepEqual(labels, ['Read this section', 'Queue'])
})

test('offers at most three buttons and names the Wiki of a match from the other one', () => {
  const { embed, labels } = rendered({
    query: 'sample rate trouble',
    confidence: 'low',
    results: [
      from(ASTRA),
      from(PRISM, { id: 'Capture', pageTitle: 'Audio Sources and Capture' }),
      from(ASTRA, { id: 'Troubleshooting', pageTitle: 'Troubleshooting' }),
      from(ASTRA, { id: 'Queue', pageTitle: 'Queue' }),
    ],
  })

  assert.deepEqual(labels, ['Read this section', 'Prism: Audio Sources and Capture', 'Troubleshooting'])
  assert.equal(embed.footer?.text, '2 other possible matches below.')
})

test('keeps button labels within Discord’s 80 characters', () => {
  const { labels } = rendered({
    query: 'long',
    confidence: 'low',
    results: [from(ASTRA), from(PRISM, { id: 'Long', pageTitle: 'Long title '.repeat(20) })],
  })
  assert.ok((labels[1]?.length ?? Infinity) <= 80)
})

test('uses each Wiki’s own label and color', () => {
  const overview = { id: 'Guide', pageTitle: 'Prism User Guide', heading: 'Prism User Guide' }
  const { embed } = rendered({ query: 'start', confidence: 'high', results: [from(PRISM, overview)] })
  assert.equal(embed.author?.name, 'Prism Wiki')
  assert.equal(embed.color, 0x22d3ee)
})

test('uses the same voice when no Wiki section matches', () => {
  const output = renderWikiResponse({ query: 'mysterious thing', confidence: 'low', results: [] })
  assert.ok([
    'I couldn’t pin that one down.',
    'I checked under the couch. Nothing.',
    'The Wiki has no idea what you’re talking about. Neither do I.',
  ].includes(String(output.content)))
})
