import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test, { type TestContext } from 'node:test'
import type { joinVoiceChannel } from '@discordjs/voice'
import { ChannelType, Collection, Events, type Client, type Guild, type VoiceChannel } from 'discord.js'
import { TranslationSettings } from '../src/app/translationSettings.js'
import type { TranslationPosts } from '../src/discord/translationPosts.js'
import { DiscordVoice } from '../src/discord/voice.js'
import type { Interpreter } from '../src/voice/interpreter.js'

const BOT = 'arsis'
const settle = () => new Promise((resolve) => { setTimeout(resolve, 5) })

interface State { id: string; channelId: string | null; member: { user: { bot: boolean } }; guild: unknown }

/** A server with two voice channels that behaves like Discord's for what the bot uses. */
async function setUp(context: TestContext) {
  const folder = await mkdtemp(join(tmpdir(), 'arsis-voice-'))
  context.after(() => rm(folder, { recursive: true }))
  const notices: string[] = []
  const subscribed: string[] = []
  const states = new Collection<string, State>()
  const client = Object.assign(new EventEmitter(), {
    user: { id: BOT }, guilds: { cache: new Collection<string, unknown>() },
  })
  const guild = {
    id: 'server', voiceStates: { cache: states }, channels: { cache: new Collection<string, unknown>() }, voiceAdapterCreator: null,
  }
  client.guilds.cache.set(guild.id, guild)
  const channel = (id: string) => {
    const made = {
      id, guild, client, type: ChannelType.GuildVoice, joinable: true,
      send: async () => {
        notices.push(id)
        return { delete: async () => { notices.splice(notices.indexOf(id), 1) } }
      },
    }
    guild.channels.cache.set(id, made)
    return made as unknown as VoiceChannel & { joinable: boolean }
  }
  const [lounge, translated] = [channel('lounge'), channel('translated')]
  const move = (id: string, channelId: string | null, bot = false) => {
    const before = states.get(id) ?? { id, channelId: null, member: { user: { bot } }, guild }
    const after = { ...before, channelId }
    states.set(id, after)
    client.emit(Events.VoiceStateUpdate, before, after)
  }
  const speaking = new EventEmitter()
  const connect = ((options: { channelId: string }) => {
    queueMicrotask(() => move(BOT, options.channelId, true))
    const subscriptions = new Map<string, EventEmitter>()
    const connection = Object.assign(new EventEmitter(), {
      state: { status: 'ready' },
      receiver: {
        speaking,
        subscriptions,
        subscribe: (id: string) => {
          subscribed.push(id)
          const stream = Object.assign(new EventEmitter(), { destroy: () => subscriptions.delete(id) })
          subscriptions.set(id, stream)
          return stream
        },
      },
      destroy: () => {
        connection.state.status = 'destroyed'
        queueMicrotask(() => { if (states.get(BOT)?.channelId === options.channelId) move(BOT, null, true) })
      },
    })
    return connection
  }) as unknown as typeof joinVoiceChannel
  const file = join(folder, 'translation.json')
  const start = async () => new DiscordVoice(
    () => async () => 0, {} as Interpreter, {} as TranslationPosts, await TranslationSettings.open(file), connect,
  )
  const voice = await start()
  return {
    voice, start, lounge, translated, move, notices, speaking, subscribed,
    client: client as unknown as Client<true>, guild: guild as unknown as Guild,
  }
}

test('joins its own channel when someone enters and leaves when the last person does', async (context) => {
  const { voice, client, guild, translated, move, notices } = await setUp(context)
  voice.listen(client)
  await voice.setAutoChannel(guild, translated)
  move('mika', 'lounge')
  move('music-bot', 'translated', true)
  await settle()
  assert.equal(voice.channelIn(guild), null)

  move('mika', 'translated')
  move('sol', 'translated')
  await settle()
  assert.equal(voice.channelIn(guild)?.id, 'translated')
  assert.deepEqual(notices, ['translated'])

  move('mika', null)
  await settle()
  assert.equal(voice.channelIn(guild)?.id, 'translated')
  move('sol', 'lounge')
  await settle()
  assert.equal(voice.channelIn(guild), null)
  assert.deepEqual(notices, [], 'the notice goes when the bot does')
})

test('joins people who were already there when it’s set up, and after a restart', async (context) => {
  const { voice, start, client, guild, translated, move } = await setUp(context)
  voice.listen(client)
  move('mika', 'translated')
  await voice.setAutoChannel(guild, translated)
  await settle()
  assert.equal(voice.channelIn(guild)?.id, 'translated')
  voice.leaveAll()
  await settle()

  const restarted = await start()
  restarted.listen(client)
  await settle()
  assert.equal(restarted.channelIn(guild)?.id, 'translated')
})

test('doesn’t leave another channel for it, but goes there afterwards', async (context) => {
  const { voice, client, guild, lounge, translated, move } = await setUp(context)
  voice.listen(client)
  await voice.setAutoChannel(guild, translated)
  move('sol', 'lounge')
  await voice.join(lounge)
  move('mika', 'translated')
  await settle()
  assert.equal(voice.channelIn(guild)?.id, 'lounge')
  move('sol', null)
  await settle()
  assert.equal(voice.channelIn(guild)?.id, 'translated')
})

test('stays away after being disconnected, until someone else joins', async (context) => {
  const { voice, client, guild, translated, move } = await setUp(context)
  voice.listen(client)
  await voice.setAutoChannel(guild, translated)
  move('mika', 'translated')
  await settle()
  move(BOT, null, true)
  await settle()
  assert.equal(voice.channelIn(guild), null)
  move('sol', 'translated')
  await settle()
  assert.equal(voice.channelIn(guild)?.id, 'translated')
})

test('leaves rather than listen somewhere it was dragged to', async (context) => {
  const { voice, client, guild, lounge, move } = await setUp(context)
  voice.listen(client)
  move('mika', 'lounge')
  await voice.join(lounge)
  move(BOT, 'translated', true)
  await settle()
  assert.equal(voice.channelIn(guild), null)
})

test('moves between channels when asked', async (context) => {
  const { voice, client, guild, lounge, translated, move } = await setUp(context)
  voice.listen(client)
  move('mika', 'lounge')
  move('sol', 'translated')
  await voice.join(lounge)
  await voice.join(translated)
  await settle()
  assert.equal(voice.channelIn(guild)?.id, 'translated')
})

test('stops joining once it’s turned off or the channel is deleted', async (context) => {
  const { voice, client, guild, translated, move } = await setUp(context)
  voice.listen(client)
  await voice.setAutoChannel(guild, translated)
  await voice.setAutoChannel(guild, null)
  move('mika', 'translated')
  await settle()
  assert.equal(voice.channelIn(guild), null)

  await voice.setAutoChannel(guild, translated)
  await settle()
  client.emit(Events.ChannelDelete, translated)
  await settle()
  assert.equal(voice.channelIn(guild), null)
  assert.equal(voice.autoChannelIn(guild), null)
})

test('listens to people once each, and never to bots', async (context) => {
  const { voice, client, lounge, move, speaking, subscribed } = await setUp(context)
  voice.listen(client)
  move('mika', 'lounge')
  move('music-bot', 'lounge', true)
  await voice.join(lounge)
  for (const id of ['mika', 'music-bot', 'mika']) speaking.emit('start', id)
  assert.deepEqual(subscribed, ['mika'])
  voice.leaveAll()
})
