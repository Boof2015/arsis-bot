import {
  entersState,
  joinVoiceChannel,
  VoiceConnectionStatus,
  type VoiceConnection,
} from '@discordjs/voice'
import {
  ChannelType,
  Events,
  type Client,
  type Guild,
  type Message,
  type VoiceChannel,
  type VoiceState,
} from 'discord.js'
import type { TranslationSettings } from '../app/translationSettings.js'
import type { Interpreter } from '../voice/interpreter.js'
import { Speaker } from '../voice/speaker.js'
import type { SpeechProbability } from '../voice/vad.js'
import type { TranslationPosts } from './translationPosts.js'

const JOIN_MILLISECONDS = 20_000
const RECONNECT_MILLISECONDS = 5_000
const NOTICE = 'I’m listening here and translating what people say into English, in this chat. '
  + 'Nothing is recorded. I leave when everyone else does.'

function hasPeople(channel: VoiceChannel): boolean {
  return channel.guild.voiceStates.cache.some((state) => (
    state.channelId === channel.id
    && state.id !== channel.client.user.id
    && !state.member?.user.bot
  ))
}

/** One voice channel being translated. */
class VoiceSession {
  readonly #speakers = new Map<string, Speaker>()
  #notice: Promise<Message | null> = Promise.resolve(null)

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

  announce(): void {
    this.#notice = this.channel.send({ content: NOTICE, allowedMentions: { parse: [] } })
      .catch((error) => {
        console.warn('Couldn’t post the voice notice.', error)
        return null
      })
  }

  stop(): void {
    // Otherwise a channel it joins on its own would fill up with these.
    void this.#notice.then((notice) => notice?.delete()).catch(() => undefined)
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
    private readonly settings: TranslationSettings,
    private readonly connect: typeof joinVoiceChannel = joinVoiceChannel,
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
    const connection = this.connect({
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
    if (isCurrent()) session.announce()
  }

  autoChannelIn(guild: Guild): VoiceChannel | null {
    const channel = guild.channels.cache.get(this.settings.autoVoiceChannel(guild.id) ?? '')
    return channel?.type === ChannelType.GuildVoice ? channel : null
  }

  /** Joins the server's own voice channel if someone is in it and the bot isn't busy elsewhere. */
  #autoJoin(guild: Guild): void {
    const channel = this.autoChannelIn(guild)
    if (!channel || this.#sessions.has(guild.id) || !hasPeople(channel)) return
    if (!channel.joinable) {
      console.warn(`Can’t join voice channel ${channel.id} on my own: it’s full, or I’m not allowed in.`)
      return
    }
    this.join(channel).catch((error) => console.error('Joining a voice channel on my own failed.', error))
  }

  async setAutoChannel(guild: Guild, channel: VoiceChannel | null): Promise<void> {
    await this.settings.setAutoVoiceChannel(guild.id, channel?.id ?? null)
    this.#autoJoin(guild)
  }

  listen(client: Client<true>): void {
    client.on(Events.VoiceStateUpdate, (before: VoiceState, after: VoiceState) => {
      const { guild } = after
      if (before.channelId === after.channelId) return
      const session = this.#sessions.get(guild.id)
      if (session && before.channelId === session.channel.id) {
        session.forget(after.id)
        if (after.id === client.user.id) {
          // Someone moved it or sent it away, so it only comes back when a person joins again.
          this.leave(guild.id)
          return
        }
        if (!hasPeople(session.channel)) {
          this.leave(guild.id)
          this.#autoJoin(guild)
        }
      }
      const isPerson = after.id !== client.user.id && !after.member?.user.bot
      if (isPerson && after.channelId === this.settings.autoVoiceChannel(guild.id)) this.#autoJoin(guild)
    })
    client.on(Events.ChannelDelete, (channel) => {
      if (!('guild' in channel)) return
      if (this.#sessions.get(channel.guild.id)?.channel.id === channel.id) this.leave(channel.guild.id)
      if (this.settings.autoVoiceChannel(channel.guild.id) === channel.id) {
        this.setAutoChannel(channel.guild, null)
          .catch((error) => console.error('Forgetting a deleted voice channel failed.', error))
      }
    })
    // People may have been waiting since before a restart.
    client.guilds.cache.forEach((guild) => this.#autoJoin(guild))
  }
}
