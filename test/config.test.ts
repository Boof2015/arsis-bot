import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import test from 'node:test'
import { loadConfig } from '../src/config.js'

function withEnvironment(values: Record<string, string | undefined>, operation: () => void): void {
  const previous = Object.fromEntries(Object.keys(values).map((name) => [name, process.env[name]]))
  const apply = (entries: Record<string, string | undefined>): void => {
    for (const [name, value] of Object.entries(entries)) {
      if (value === undefined) delete process.env[name]
      else process.env[name] = value
    }
  }
  try {
    apply(values)
    operation()
  } finally {
    apply(previous)
  }
}

test('keeps each Wiki in its own directory', () => {
  withEnvironment({ ASTRA_WIKI_DIRECTORY: undefined, PRISM_WIKI_DIRECTORY: '../prism.wiki' }, () => {
    assert.deepEqual(loadConfig({ requireDiscord: false }).wikiDirectories, {
      astra: resolve('data/wikis/astra'),
      prism: resolve('../prism.wiki'),
    })
  })
})

test('requires Discord credentials only when the bot itself starts', () => {
  withEnvironment({ DISCORD_TOKEN: undefined, DISCORD_CLIENT_ID: undefined }, () => {
    assert.throws(() => loadConfig(), /DISCORD_TOKEN/)
    assert.equal(loadConfig({ requireDiscord: false }).discordToken, '')
  })
})

test('never polls more than once a minute', () => {
  withEnvironment({ WIKI_POLL_MINUTES: '0.1' }, () => {
    assert.equal(loadConfig({ requireDiscord: false }).wikiPollMilliseconds, 60_000)
  })
})
