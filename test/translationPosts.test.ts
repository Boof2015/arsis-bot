import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { Collection, DiscordAPIError, MessageFlags, SnowflakeUtil, type GuildMember, type Message, type VoiceChannel } from 'discord.js'
import { TranslationSettings } from '../src/app/translationSettings.js'
import { TranslationPosts } from '../src/discord/translationPosts.js'

interface Sent { id: string; content: string; [option: string]: unknown }

/** A channel that behaves like Discord's for the few calls the posts make. */
function fakeChannel(options: { thread?: boolean; emoji?: object } = {}) {
  const sent: Sent[] = []
  const webhooks: Array<Record<string, unknown>> = []
  let created = 0
  const unknown = (code: number) => new DiscordAPIError(
    { code, message: 'Unknown' }, code, 404, 'POST', 'https://discord.test', {},
  )
  const client = { application: { id: 'app' } }
  const guild = { emojis: { cache: new Collection([['4', options.emoji ?? { name: 'other' }]]) } }
  const home = {
    id: '20',
    client,
    guild,
    isThread: () => false,
    fetchWebhooks: async () => webhooks,
    createWebhook: async () => {
      created += 1
      const webhook = {
        applicationId: 'app',
        token: 'token',
        isIncoming: () => true,
        send: async (message: Omit<Sent, 'id'>) => {
          if (!webhooks.includes(webhook)) throw unknown(10015)
          const post = { ...message, id: SnowflakeUtil.generate().toString() } as Sent
          sent.push(post)
          return post
        },
        editMessage: async (id: string, change: { content: string }) => {
          Object.assign(sent.find((post) => post.id === id)!, change)
        },
        deleteMessage: async (id: string) => {
          const index = sent.findIndex((post) => post.id === id)
          if (index < 0) throw unknown(10008)
          sent.splice(index, 1)
        },
      }
      webhooks.push(webhook)
      return webhook
    },
  }
  const messages = {
    fetch: async () => sent.map((post) => ({
      ...post, webhookId: 'hook', applicationId: 'app', client: { application: { id: 'app' } },
    })),
  }
  const channel = options.thread
    ? { id: '30', client, guild, isThread: () => true, parent: home, parentId: home.id, messages }
    : { ...home, messages }
  return { channel, sent, webhooks, created: () => created }
}

function messageIn(channel: unknown, age = 0): Message<true> {
  const id = SnowflakeUtil.generate({ timestamp: Date.now() - age + 5 }).toString()
  return {
    id,
    channel,
    url: `https://discord.com/channels/10/20/${id}`,
    createdTimestamp: Date.now() - age,
    member: { displayName: 'Mika', displayAvatarURL: () => 'https://cdn.test/mika.png' },
    author: { displayName: 'mika', username: 'mika_01' },
  } as unknown as Message<true>
}

const english = (text: string) => [{ from: 'pl', to: 'en', text }]

test('posts as the sender, silently and without pinging anyone', async () => {
  const { channel, sent } = fakeChannel()
  const message = messageIn(channel)
  await new TranslationPosts().of(message).show(english('hi @everyone'))
  assert.equal(sent[0]?.content, `-# [↳](${message.url}) Translation from Polish\n> hi @everyone`)
  assert.equal(sent[0]?.username, 'Mika')
  assert.equal(sent[0]?.avatarURL, 'https://cdn.test/mika.png')
  assert.deepEqual(sent[0]?.allowedMentions, { parse: [] })
  assert.deepEqual(sent[0]?.flags, [MessageFlags.SuppressEmbeds, MessageFlags.SuppressNotifications])
})

test('uses one webhook per channel, and makes a new one if it gets deleted', async () => {
  const { channel, sent, webhooks, created } = fakeChannel()
  const posts = new TranslationPosts()
  await Promise.all([1, 2, 3].map((n) => posts.of(messageIn(channel)).show(english(`${n}`))))
  assert.equal(created(), 1)
  webhooks.length = 0
  await posts.of(messageIn(channel)).show(english('4'))
  assert.equal(created(), 2)
  assert.equal(sent.length, 4)
})

test('edits its post instead of adding another, and removes it with the message', async () => {
  const { channel, sent } = fakeChannel()
  const posts = new TranslationPosts()
  const post = posts.of(messageIn(channel))
  await Promise.all([post.show(english('one')), post.show(english('two'))])
  assert.equal(sent.length, 1)
  assert.match(sent[0]!.content, /> two$/)
  await post.remove()
  assert.equal(sent.length, 0)
  await post.remove()
})

test('finds its post again after a restart', async () => {
  const { channel, sent } = fakeChannel()
  const message = messageIn(channel, 60_000)
  await new TranslationPosts().of(message).show(english('before'))
  const restarted = new TranslationPosts()
  await restarted.of(message).show(english('after'))
  assert.equal(sent.length, 1)
  assert.match(sent[0]!.content, /> after$/)
  await restarted.ofDeleted(message.channel, message.id).remove()
  assert.equal(sent.length, 0)
})

test('doesn’t add a first translation to a message from long ago', async () => {
  const { channel, sent } = fakeChannel()
  await new TranslationPosts().of(messageIn(channel, 3_600_000)).show(english('late'))
  assert.equal(sent.length, 0)
})

test('posts inside a thread through its parent channel’s webhook', async () => {
  const { channel, sent } = fakeChannel({ thread: true })
  await new TranslationPosts().of(messageIn(channel)).show(english('hi'))
  assert.equal(sent[0]?.threadId, '30')
})

test('remembers which channels are on', async (context) => {
  const directory = await mkdtemp(join(tmpdir(), 'arsis-translation-'))
  context.after(() => rm(directory, { recursive: true, force: true }))
  const file = join(directory, 'nested', 'translation.json')
  const settings = await TranslationSettings.open(file)
  await Promise.all([settings.set('1', true), settings.set('2', true), settings.set('1', false)])
  const reopened = await TranslationSettings.open(file)
  assert.equal(reopened.isOn('1'), false)
  assert.equal(reopened.isOn('2'), true)
})

test('posts speech under the speaker’s name and remembers their own words', async () => {
  const { channel, sent } = fakeChannel()
  const posts = new TranslationPosts()
  const member = {
    displayName: 'Mika', user: { displayName: 'mika', username: 'mika_01' }, displayAvatarURL: () => 'https://cdn.test/mika.png',
  } as unknown as GuildMember
  await posts.showSpeech(channel as unknown as VoiceChannel, member, {
    from: 'fr', to: 'en', text: 'see you tomorrow', spoken: 'à demain',
  })
  assert.equal(sent[0]?.content, '-# ↳ Translation from French\n> see you tomorrow')
  assert.equal(sent[0]?.username, 'Mika')
  assert.deepEqual(sent[0]?.allowedMentions, { parse: [] })
  assert.equal(posts.spokenWords(sent[0]!.id), 'à demain')
  assert.equal(posts.spokenWords('1'), null)
})

test('uses the server’s translation emoji, and goes without when there is none', async () => {
  const icon = '<:translation:4>'
  for (const [emoji, quoted] of [
    [{ name: 'translation', toString: () => icon }, `> ${icon} hi`],
    [{ name: 'translation', available: false, toString: () => icon }, '> hi'],
    [{ name: 'kek', toString: () => '<:kek:5>' }, '> hi'],
  ] as const) {
    const { channel, sent } = fakeChannel({ emoji })
    const message = messageIn(channel)
    await new TranslationPosts().of(message).show(english('hi'))
    assert.equal(sent[0]?.content, `-# [↳](${message.url}) Translation from Polish\n${quoted}`)
  }
})
