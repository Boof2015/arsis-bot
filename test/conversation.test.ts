import assert from 'node:assert/strict'
import test from 'node:test'
import {
  ConversationTranslator,
  type ChatMessage,
  type TranslatedText,
  type TranslationPost,
} from '../src/translation/conversation.js'
import { ExpiredError, QueueFullError, WorkQueue } from '../src/translation/queue.js'
import { GemmaTranslator, type Translator } from '../src/translation/translator.js'

/** Messages look like "ja:text", so the language is known. */
const detector = {
  detect: async (text: string) => (/^[a-z]{2}:/.test(text) ? text.slice(0, 2) : null),
}
const translator: Translator = {
  translate: async (text, from, to) => `${from}>${to} ${text.slice(3)}`,
}

function message(text: string, repliedTo: string | null = null): ChatMessage {
  return { id: '1', text, replied: async () => (repliedTo ? { text: repliedTo } : null) }
}

class Post implements TranslationPost {
  shown: readonly TranslatedText[] | null = null
  async show(translations: readonly TranslatedText[]): Promise<void> { this.shown = translations }
  async remove(): Promise<void> { this.shown = null }
  get languages(): string[] { return this.shown?.map(({ to }) => to) ?? [] }
}

async function languagesFor(text: string, repliedTo: string | null = null): Promise<string[]> {
  const post = new Post()
  await new ConversationTranslator(detector, translator).created(message(text, repliedTo), post)
  return post.languages
}

test('translates into English, and into the language of whoever is being answered', async () => {
  assert.deepEqual(await languagesFor('ja:hello'), ['en'])
  assert.deepEqual(await languagesFor('en:hello'), [])
  assert.deepEqual(await languagesFor('en:hello', 'ja:hi'), ['ja'])
  assert.deepEqual(await languagesFor('fr:hello', 'ja:hi'), ['en', 'ja'])
  assert.deepEqual(await languagesFor('ja:hello', 'ja:hi'), ['en'])
  assert.deepEqual(await languagesFor('ja:hello', 'en:hi'), ['en'])
  assert.deepEqual(await languagesFor('kkkk', 'ja:hi'), [])
})

test('an edit replaces the translation, or removes one that is no longer needed', async () => {
  const conversation = new ConversationTranslator(detector, translator)
  const post = new Post()
  await conversation.created(message('ja:one'), post)
  await conversation.edited(message('ja:two'), post)
  assert.equal(post.shown?.[0]?.text, 'ja>en two')
  await conversation.edited(message('en:three'), post)
  assert.equal(post.shown, null)
})

test('a message deleted or edited while being translated never shows the old text', async () => {
  const waiting: Array<() => void> = []
  const slow: Translator = {
    translate: (text) => new Promise((resolve) => waiting.push(() => resolve(text.slice(3)))),
  }
  const settle = () => new Promise((resolve) => setImmediate(resolve))
  const conversation = new ConversationTranslator(detector, slow)

  const deletedPost = new Post()
  const first = conversation.created(message('ja:secret'), deletedPost)
  await settle()
  await conversation.deleted('1', deletedPost)
  waiting.shift()!()
  await first
  assert.equal(deletedPost.shown, null)

  const editedPost = new Post()
  const old = conversation.created(message('ja:old'), editedPost)
  await settle()
  const edit = conversation.edited(message('ja:new'), editedPost)
  await settle()
  waiting.pop()!()
  await edit
  waiting.pop()!()
  await old
  assert.equal(editedPost.shown?.[0]?.text, 'new')
})

test('the queue runs one job at a time, with people who are waiting first', async () => {
  const queue = new WorkQueue()
  const order: string[] = []
  let running = 0
  const job = (name: string) => async () => {
    assert.equal(running += 1, 1)
    await new Promise((resolve) => setImmediate(resolve))
    order.push(name)
    running -= 1
  }
  await Promise.all([
    queue.add(job('first')),
    queue.add(job('routine')),
    queue.add(job('urgent 1'), { urgent: true }),
    queue.add(job('urgent 2'), { urgent: true }),
  ])
  assert.deepEqual(order, ['first', 'urgent 1', 'urgent 2', 'routine'])
})

test('the queue drops work that waited too long, refuses too much, and survives failures', async () => {
  let time = 0
  const queue = new WorkQueue(1, 1_000, () => time)
  const slow = queue.add(async () => {
    await new Promise((resolve) => setImmediate(resolve))
    time = 5_000
    throw new Error('model down')
  })
  const late = queue.add(async () => 'late')
  const extra = queue.add(async () => 'extra')
  await Promise.all([
    assert.rejects(slow, /model down/),
    assert.rejects(late, ExpiredError),
    assert.rejects(extra, QueueFullError),
  ])
  assert.equal(await queue.add(async () => 'next'), 'next')
})

test('the translator restores mentions, reuses results, and retries after a failure', async () => {
  const prompts: string[] = []
  let failing = true
  const gemma = new GemmaTranslator({
    complete: async ({ user }) => {
      prompts.push(user)
      if (failing) throw new Error('model down')
      return '"hey <1> look"'
    },
  })
  await assert.rejects(gemma.translate('oi <@123> olha', 'pt', 'en'), /model down/)
  failing = false
  assert.equal(await gemma.translate('oi <@123> olha', 'pt', 'en'), 'hey <@123> look')
  assert.equal(await gemma.translate('oi <@123> olha', 'pt', 'en'), 'hey <@123> look')
  assert.equal(prompts.length, 2)
  assert.match(prompts[1]!, /full quoted Portuguese message into English[\s\S]*"oi <1> olha"$/)
})

test('never passes off an answer in the wrong script as a translation', async () => {
  const answering = (answer: string) => new GemmaTranslator({ complete: async () => answer })
  const source = "lmao i can't breathe"
  await assert.rejects(answering("w i can't breathe").translate(source, 'en', 'ja'), /isn't written in Japanese/)
  assert.equal(await answering('www 息できない').translate(source, 'en', 'ja'), 'www 息できない')
  assert.equal(await answering('Astra Signal betaを見て').translate('check the Astra Signal beta', 'en', 'ja'), 'Astra Signal betaを見て')
  assert.equal(await answering('哈哈').translate('haha yes', 'en', 'zh-TW'), '哈哈')
  assert.equal(await answering('mdr j’en peux plus').translate(source, 'en', 'fr'), 'mdr j’en peux plus')
  assert.equal(await answering('Radiohead').translate('Radiohead', 'en', 'ja'), null)
})

test('tells the detector who wrote the message and who wrote the one being answered', async () => {
  const asked: Array<[string, string | undefined]> = []
  const noting = {
    detect: async (text: string, writer?: string) => { asked.push([text, writer]); return 'pl' },
  }
  await new ConversationTranslator(noting, translator).created(
    { id: '1', text: 'siema', writer: 'xokix', replied: async () => ({ text: 'spoko', writer: 'yukiro' }) },
    new Post(),
  )
  assert.deepEqual(asked, [['siema', 'xokix'], ['spoko', 'yukiro']])
})
