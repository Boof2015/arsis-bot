import {
  entersState,
  joinVoiceChannel,
  VoiceConnectionStatus,
  type VoiceConnection,
} from '@discordjs/voice'
import { Events, type Client, type Guild, type VoiceChannel, type VoiceState } from 'discord.js'
import type { Interpreter } from '../voice/interpreter.js'
import { Speaker } from '../voice/speaker.js'
import type { SpeechProbability } from '../voice/vad.js'
import type { TranslationPosts } from './translationPosts.js'

const JOIN_MILLISECONDS = 20_000
const RECONNECT_MILLISECONDS = 5_000
const NOTICE = 'I’m listening here and translating what people say into English, in this chat. '
  + 'Nothing is recorded. I leave when everyone else does.'

/** One voice channel being translated. */
class VoiceSession {
  readonly #speakers = new Map<string, Speaker>()

  constructor(
    readonly channel: VoiceChannel,
    readonly connection: VoiceConnection,
    private readonly listenTo: () => SpeechProbability,
    private readonly interpreter: Interpreter,
    private readonly posts: TranslationPosts,
  ) {
    connection.receiver.speaking.on('start', (userId) => this.#subscribe(userId))
  }

  #subscribe(userId: string): void {
    const { receiver } = this.connection
    if (receiver.subscriptions.has(userId)) return
    const member = this.channel.guild.voiceStates.cache.get(userId)?.member
    if (!member || member.user.bot) return
    const speaker = this.#speakers.get(userId) ?? new Speaker(this.listenTo(), (samples) => {
      this.interpreter.add(samples, (translation) => (
        this.posts.showSpeech(this.channel, member, translation)
      ))
    })
    this.#speakers.set(userId, speaker)
    receiver.subscribe(userId)
      .on('data', (packet: Buffer) => speaker.hear(packet))
      // The stream ends with this, and the next thing they say opens a new one.
      .on('error', (error) => console.warn(`Lost someone’s audio for a moment: ${error.message}`))
  }

  forget(userId: string): void {
    this.connection.receiver.subscriptions.get(userId)?.destroy()
    this.#speakers.get(userId)?.stop()
    this.#speakers.delete(userId)
  }

  isEmpty(): boolean {
    return !this.channel.guild.voiceStates.cache.some((state) => (
      state.channelId === this.channel.id
      && state.id !== this.channel.client.user.id
      && !state.member?.user.bot
    ))
  }

  stop(): void {
    for (const userId of [...this.#speakers.keys()]) this.forget(userId)
    if (this.connection.state.status !== VoiceConnectionStatus.Destroyed) this.connection.destroy()
  }
}

/** Translates voice channels, at most one per server, which is all Discord allows a bot. */
export class DiscordVoice {
  readonly #sessions = new Map<string, VoiceSession>()

  constructor(
    private readonly listenTo: () => SpeechProbability,
    private readonly interpreter: Interpreter,
    private readonly posts: TranslationPosts,
  ) {}

  channelIn(guild: Guild): VoiceChannel | null {
    return this.#sessions.get(guild.id)?.channel ?? null
  }

  leave(guildId: string): boolean {
    const session = this.#sessions.get(guildId)
    this.#sessions.delete(guildId)
    session?.stop()
    return session !== undefined
  }

  leaveAll(): void {
    for (const guildId of [...this.#sessions.keys()]) this.leave(guildId)
  }

  async join(channel: VoiceChannel): Promise<void> {
    if (this.channelIn(channel.guild)?.id === channel.id) return
    this.leave(channel.guild.id)
    const connection = joinVoiceChannel({
      channelId: channel.id,
      guildId: channel.guild.id,
      adapterCreator: channel.guild.voiceAdapterCreator,
      selfDeaf: false,
      selfMute: true,
    })
    connection.on('error', (error) => console.error('The voice connection had a problem.', error))
    const session = new VoiceSession(channel, connection, this.listenTo, this.interpreter, this.posts)
    this.#sessions.set(channel.guild.id, session)
    const isCurrent = () => this.#sessions.get(channel.guild.id) === session
    try {
      await entersState(connection, VoiceConnectionStatus.Ready, JOIN_MILLISECONDS)
    } catch (error) {
      if (isCurrent()) this.leave(channel.guild.id)
      throw error
    }
    connection.on(VoiceConnectionStatus.Disconnected, async () => {
      try {
        // Discord sometimes moves a call to another server, and that reconnects on its own.
        await Promise.race([
          entersState(connection, VoiceConnectionStatus.Signalling, RECONNECT_MILLISECONDS),
          entersState(connection, VoiceConnectionStatus.Connecting, RECONNECT_MILLISECONDS),
        ])
      } catch {
        if (isCurrent()) this.leave(channel.guild.id)
      }
    })
    await channel.send({ content: NOTICE, allowedMentions: { parse: [] } })
      .catch((error) => console.warn('Couldn’t post the voice notice.', error))
  }

  listen(client: Client<true>): void {
    client.on(Events.VoiceStateUpdate, (before: VoiceState, after: VoiceState) => {
      const session = this.#sessions.get(after.guild.id)
      if (before.channelId !== session?.channel.id || after.channelId === before.channelId) return
      session.forget(after.id)
      // Also when the bot itself is moved: nobody in the new channel asked for this.
      if (after.id === client.user.id || session.isEmpty()) this.leave(after.guild.id)
    })
    client.on(Events.ChannelDelete, (channel) => {
      if ('guildId' in channel && this.#sessions.get(channel.guildId)?.channel.id === channel.id) {
        this.leave(channel.guildId)
      }
    })
  }
}
