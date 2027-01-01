import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test, { type TestContext } from 'node:test'
import { WikiLibrary } from '../src/app/wikiLibrary.js'
import type { BotConfig } from '../src/config.js'

/** Keyword-only, so the embedding model isn't needed. */
async function libraryWith(
  context: TestContext,
  pages: { astra?: string; prism?: string },
): Promise<{ library: WikiLibrary; directory: string }> {
  const directory = await mkdtemp(join(tmpdir(), 'arsis-wikis-'))
  context.after(() => rm(directory, { recursive: true, force: true }))
  for (const [wiki, markdown] of Object.entries(pages)) {
    await mkdir(join(directory, wiki))
    await writeFile(join(directory, wiki, 'Guide.md'), markdown)
  }
  const config: BotConfig = {
    discordToken: '',
    discordGuildId: null,
    wikiDirectories: { astra: join(directory, 'astra'), prism: join(directory, 'prism') },
    wikiSyncEnabled: false,
    wikiPollMilliseconds: 60_000,
    semanticEnabled: false,
    modelCacheDirectory: join(directory, 'models'),
    embeddingCacheDirectory: join(directory, 'embeddings'),
    botStateFile: join(directory, 'state.json'),
    translationModelUrl: null,
    speechModelUrl: null,
    translationSettingsFile: join(directory, 'translation.json'),
  }
  return { library: new WikiLibrary(config), directory }
}

const ASTRA_PAGE = '# Guide\n\nAstra plays music.\n\n## Themes\n\nChange how Astra looks.\n'
const PRISM_PAGE = '# Guide\n\nPrism draws meters.\n\n## Themes\n\nChange how Prism looks.\n\n## Spectrogram\n\nShows frequency over time.\n'

test('a chosen or named Wiki is the only one searched', async (context) => {
  const { library } = await libraryWith(context, { astra: ASTRA_PAGE, prism: PRISM_PAGE })
  await library.refresh(true)

  for (const response of [
    await library.search('themes', 3, 'prism'),
    await library.search('themes in Prism'),
  ]) {
    assert.ok(response.results.length > 0)
    assert.ok(response.results.every(({ wiki }) => wiki.id === 'prism'))
  }
})

test('an open question reaches whichever Wiki has the answer', async (context) => {
  const { library } = await libraryWith(context, { astra: ASTRA_PAGE, prism: PRISM_PAGE })
  await library.refresh(true)

  const specific = await library.search('spectrogram')
  assert.equal(specific.results[0]?.wiki.id, 'prism')
  const shared = await library.search('themes')
  assert.deepEqual(new Set(shared.results.map(({ wiki }) => wiki.id)), new Set(['astra', 'prism']))
})

test('one missing Wiki leaves the other searchable, and it recovers later', async (context) => {
  context.mock.method(console, 'error', () => undefined)
  const { library, directory } = await libraryWith(context, { astra: ASTRA_PAGE })
  await library.start()
  context.after(() => library.stop())

  assert.equal((await library.search('themes')).results[0]?.wiki.id, 'astra')
  await assert.rejects(library.search('themes', 3, 'prism'), /Prism Wiki index is not ready/)

  await mkdir(join(directory, 'prism'))
  await writeFile(join(directory, 'prism', 'Guide.md'), PRISM_PAGE)
  await library.refresh(false)
  assert.equal((await library.search('spectrogram')).results[0]?.wiki.id, 'prism')
})
