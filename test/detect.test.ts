import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import test from 'node:test'
import { loadEvaluationQueries } from '../src/evaluation/cases.js'
import { CascadeDetector, loadGuesser } from '../src/translation/detect.js'
import type { ChatModel, ChatRequest } from '../src/translation/model.js'

const guess = await loadGuesser()

class Arbiter implements ChatModel {
  readonly requests: ChatRequest[] = []
  constructor(private readonly answer = 'en') {}
  async complete(request: ChatRequest): Promise<string> {
    this.requests.push(request)
    return this.answer
  }
}

test('agreement between the two detectors settles it without the model', async () => {
  const arbiter = new Arbiter()
  const detector = new CascadeDetector(guess, arbiter)
  assert.equal(await detector.detect('não consigo abrir o app'), 'pt')
  assert.equal(await detector.detect('wie ändert man das design?'), 'de')
  assert.equal(await detector.detect('anyone tried the beta yet?'), 'en')
  assert.equal(arbiter.requests.length, 0)
})

test('the script alone settles Japanese, Korean, Chinese and Thai', async () => {
  const detector = new CascadeDetector(guess, new Arbiter())
  assert.equal(await detector.detect('Astraのテーマってどうやって変えるの？'), 'ja')
  assert.equal(await detector.detect('소리가 안 나요'), 'ko')
  assert.equal(await detector.detect('早上好'), 'zh')
  assert.equal(await detector.detect('เพลงนี้ดีมาก'), 'th')
})

test('ignores laughter and messages without words', async () => {
  const detector = new CascadeDetector(guess, new Arbiter())
  for (const text of ['kkkkk', 'jajaja', 'ㅋㅋㅋ', 'wkwkwk', '草', 'lol', '404', '🔥🔥', '<:kek:123>', 'https://example.com/hola']) {
    assert.equal(await detector.detect(text), null, text)
  }
})

test('asks the model only to choose between plausible languages', async () => {
  const arbiter = new Arbiter('en')
  const detector = new CascadeDetector(guess, arbiter)
  assert.equal(await detector.detect('idk man'), 'en')
  const [request] = arbiter.requests
  assert.ok(request?.choices?.includes('en'))
  assert.ok((request?.choices?.length ?? 0) <= 5)
})

test('English questions rarely need the model and are never called foreign without it', async () => {
  const arbiter = new Arbiter('en')
  const detector = new CascadeDetector(guess, arbiter)
  const questions = [
    ...await loadEvaluationQueries(resolve('test/queries-astra')),
    ...await loadEvaluationQueries(resolve('test/queries-prism')),
  ]
  for (const { query } of questions) assert.equal(await detector.detect(query), 'en', query)
  assert.ok(arbiter.requests.length < questions.length * 0.03)
})

test('skips laughter however it’s spelled, but not words that look like it', async () => {
  const detector = new CascadeDetector(async () => ({ eld: ['de'], fasttext: 'de', sureness: 1 }), {
    complete: async () => { throw new Error('the model isn’t needed') },
  })
  for (const laugh of [
    'Hahahaha!', 'Ha ha ha.', 'jajaja', 'kkkkk', 'ㅋㅋㅋ', 'ハハハハ!', 'はははは', 'あははは', 'アハハ', 'えへへ', 'ふふふ', '하하하', '哈哈哈', 'χαχαχα', 'ههههه',
  ]) assert.equal(await detector.detect(laugh), null, laugh)
  for (const [words, language] of [['はは', 'ja'], ['母はどこ?', 'ja'], ['하지마', 'ko'], ['Hallo', 'de']] as const) {
    assert.equal(await detector.detect(words), language, words)
  }
})

test('tells the model what someone usually writes in, but only when a short message is a toss-up', async () => {
  const arbiter = new Arbiter('pl')
  let time = 0
  const detector = new CascadeDetector(guess, arbiter, undefined, () => time)
  const hint = /other messages were in Polish/

  // Both detectors take this joke for Spanish, and nothing is known about the writer yet.
  assert.equal(await detector.detect('Bajo jajo', 'yukiro'), 'es')
  assert.equal(await detector.detect('Nie ten język', 'yukiro'), 'pl')
  assert.equal(arbiter.requests.length, 0)

  assert.equal(await detector.detect('Bajo jajo', 'yukiro'), 'pl')
  assert.match(arbiter.requests[0]!.user, hint)
  assert.ok(arbiter.requests[0]!.choices?.includes('pl'))

  // Obvious messages stay what they are, whatever the writer's other language is.
  assert.equal(await detector.detect('anyone tried the beta yet?', 'yukiro'), 'en')
  assert.equal(arbiter.requests.length, 1)

  // Other people aren't affected, and neither is anyone after a day.
  assert.equal(await detector.detect('Bajo jajo', 'someone else'), 'es')
  assert.equal(await detector.detect('Bajo jajo'), 'es')
  time = 25 * 60 * 60 * 1_000
  assert.equal(await detector.detect('Bajo jajo', 'yukiro'), 'es')
  assert.equal(arbiter.requests.length, 1)
})

test('never learns what someone writes in from a word or two', async () => {
  const arbiter = new Arbiter('en')
  const detector = new CascadeDetector(async (words) => (words === 'im dead'
    ? { eld: ['de'], fasttext: 'de', sureness: 0.99 }
    : { eld: ['es'], fasttext: 'es', sureness: 0.5 }), arbiter)
  assert.equal(await detector.detect('im dead', 'boof'), 'de')
  assert.equal(await detector.detect('bajo', 'boof'), 'es')
  assert.equal(arbiter.requests.length, 0)
})
