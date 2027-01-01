import assert from 'node:assert/strict'
import test from 'node:test'
import { WorkQueue } from '../src/translation/queue.js'
import { Interpreter, type SpokenTranslation } from '../src/voice/interpreter.js'
import type { Transcript } from '../src/voice/transcriber.js'

const LANGUAGES: Record<string, string> = { 'à demain': 'fr', 'bis morgen': 'de', 'see you': 'en', 'до завтра': 'ru' }

/** The first sample picks what the speech model hears. */
function setUp(transcripts: Transcript[], options: { now?: () => number } = {}) {
  const shown: SpokenTranslation[] = []
  const interpreter = new Interpreter(
    { transcribe: async (samples) => transcripts[samples[0]!]! },
    { detect: async (text) => LANGUAGES[text] ?? null },
    { translate: async (text, _from, to) => `${text} in ${to}` },
    new WorkQueue(),
    options.now,
  )
  const say = (index: number): Promise<void> => new Promise((resolve) => {
    interpreter.add(Float32Array.of(index), async (translation) => { shown.push(translation) })
    setTimeout(resolve, 5)
  })
  return { shown, say, interpreter }
}

test.beforeEach((context) => {
  if (!('mock' in context)) return
  for (const method of ['info', 'warn', 'error'] as const) context.mock.method(console, method, () => undefined)
})

test('translates speech into English and leaves English alone', async () => {
  const { shown, say } = setUp([{ text: 'à demain', sureness: 0.97 }, { text: 'see you', sureness: 0.99 }])
  await say(0)
  await say(1)
  assert.deepEqual(shown, [{ language: 'fr', text: 'à demain in en', spoken: 'à demain' }])
})

test('stays quiet when the model is unsure, hears nothing, or the language isn’t one it knows', async () => {
  const { shown, say } = setUp([
    { text: 'à demain', sureness: 0.7 }, { text: '', sureness: 0 }, { text: 'до завтра', sureness: 0.95 },
  ])
  for (const index of [0, 1, 2]) await say(index)
  assert.deepEqual(shown, [])
})

test('keeps the order people spoke in', async () => {
  const { shown, say } = setUp([{ text: 'à demain', sureness: 0.9 }, { text: 'bis morgen', sureness: 0.9 }])
  await Promise.all([say(0), say(1), say(0)])
  assert.deepEqual(shown.map(({ language }) => language), ['fr', 'de', 'fr'])
})

test('skips speech that waited too long', async () => {
  let time = 0
  const { shown, interpreter } = setUp([{ text: 'à demain', sureness: 0.9 }], { now: () => time })
  const show = async (translation: SpokenTranslation): Promise<void> => {
    shown.push(translation)
    time += 30_000
  }
  interpreter.add(Float32Array.of(0), show)
  interpreter.add(Float32Array.of(0), show)
  await new Promise((resolve) => setTimeout(resolve, 10))
  assert.equal(shown.length, 1)
})

test('carries on after a failure', async () => {
  const { shown, interpreter, say } = setUp([{ text: 'à demain', sureness: 0.9 }])
  interpreter.add(Float32Array.of(0), async () => { throw new Error('Discord is down') })
  await say(0)
  assert.equal(shown.length, 1)
})
