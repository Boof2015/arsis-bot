import {
  DiscordAPIError,
  MessageFlags,
  RESTJSONErrorCodes,
  SnowflakeUtil,
  type GuildMember,
  type GuildTextBasedChannel,
  type Message,
  type VoiceChannel,
  type Webhook,
  type WebhookType,
} from 'discord.js'
import type { TranslatedText, TranslationPost } from '../translation/conversation.js'
import type { SpokenTranslation } from '../voice/interpreter.js'
import { formatSpeech, formatTranslations, translatedMessageId, webhookName } from './translationFormat.js'

type ChannelWebhook = Webhook<WebhookType.Incoming>

const REMEMBERED_POSTS = 2_000
/** After this long, a new post would land far from the message it belongs to. */
const LATE_POST_MILLISECONDS = 5 * 60_000

function isUnknown(error: unknown, code: number): boolean {
  return error instanceof DiscordAPIError && error.code === code
}

/** The channel that holds the settings and webhook for a message's channel. */
export function homeChannelId(channel: GuildTextBasedChannel): string {
  return channel.isThread() ? channel.parentId ?? channel.id : channel.id
}

/** Whether a message is one of this bot's translation posts. */
export function isTranslationPost(message: Message): boolean {
  return message.webhookId !== null
    && message.applicationId === message.client.application.id
    && translatedMessageId(message.content) !== null
}

/** Publishes translations through one webhook per channel, under the sender's name. */
export class TranslationPosts {
  readonly #webhooks = new Map<string, Promise<ChannelWebhook>>()
  readonly #postIds = new Map<string, string>()
  readonly #spoken = new Map<string, string>()
  readonly #pending = new Map<string, Promise<unknown>>()
  readonly #startedAt = Date.now()
  /** Goes in front of each translation. */
  icon: string | null = null

  async #openWebhook(channel: GuildTextBasedChannel): Promise<ChannelWebhook> {
    const home = channel.isThread() ? channel.parent : channel
    if (!home) throw new Error('This thread has no parent channel.')
    const existing = (await home.fetchWebhooks()).find((webhook) => (
      webhook.applicationId === channel.client.application.id && webhook.isIncoming() && webhook.token
    ))
    return (existing as ChannelWebhook | undefined)
      ?? await home.createWebhook({ name: 'Arsis translations' })
  }

  async #withWebhook<T>(
    channel: GuildTextBasedChannel,
    use: (webhook: ChannelWebhook) => Promise<T>,
  ): Promise<T> {
    const key = homeChannelId(channel)
    const open = (): Promise<ChannelWebhook> => {
      const opening = this.#openWebhook(channel)
      this.#webhooks.set(key, opening)
      opening.catch(() => this.#webhooks.delete(key))
      return opening
    }
    try {
      return await use(await (this.#webhooks.get(key) ?? open()))
    } catch (error) {
      if (!isUnknown(error, RESTJSONErrorCodes.UnknownWebhook)) throw error
      // Somebody deleted it in the channel's settings.
      return use(await open())
    }
  }

  /** Posts from before a restart are found through the link each one carries. */
  async #findPost(channel: GuildTextBasedChannel, messageId: string): Promise<string | null> {
    const remembered = this.#postIds.get(messageId)
    if (remembered) return remembered
    if (SnowflakeUtil.timestampFrom(messageId) > this.#startedAt) return null
    const following = await channel.messages.fetch({ after: messageId, limit: 50 })
    return following.find((message) => (
      isTranslationPost(message) && translatedMessageId(message.content) === messageId
    ))?.id ?? null
  }

  async #send(
    channel: GuildTextBasedChannel,
    { name, avatar }: { name: string; avatar: string },
    contentWith: (icon: string | null) => string,
  ): Promise<string> {
    const threadId = channel.isThread() ? { threadId: channel.id } : {}
    const { icon } = this
    return this.#withWebhook(channel, async (webhook) => {
      const post = await webhook.send({
        content: contentWith(icon),
        username: name,
        avatarURL: avatar,
        allowedMentions: { parse: [] },
        flags: [MessageFlags.SuppressEmbeds, MessageFlags.SuppressNotifications],
        ...threadId,
      })
      // Discord swaps an emoji for its plain name where it can't be used.
      if (icon && post.content && !post.content.includes(icon)) {
        console.warn('Discord doesn’t allow my emoji in these posts, so I’m leaving it out.')
        this.icon = null
        await webhook.editMessage(post.id, {
          content: contentWith(null), allowedMentions: { parse: [] }, ...threadId,
        })
      }
      return post.id
    })
  }

  /** One change at a time per message, so an edit can't overtake the first post. */
  #inOrder<T>(messageId: string, change: () => Promise<T>): Promise<T> {
    const result = (this.#pending.get(messageId) ?? Promise.resolve()).then(change, change)
    const settled = result.then(() => undefined, () => undefined)
    this.#pending.set(messageId, settled)
    void settled.then(() => {
      if (this.#pending.get(messageId) === settled) this.#pending.delete(messageId)
    })
    return result
  }

  async #show(message: Message<true>, translations: readonly TranslatedText[]): Promise<void> {
    const { channel } = message
    const contentWith = (icon: string | null) => formatTranslations(translations, { link: message.url, icon })
    const threadId = channel.isThread() ? { threadId: channel.id } : {}
    const existing = await this.#findPost(channel, message.id)
    if (existing) {
      await this.#withWebhook(channel, (webhook) => (
        webhook.editMessage(existing, {
          content: contentWith(this.icon), allowedMentions: { parse: [] }, ...threadId,
        })
      ))
      return
    }
    if (Date.now() - message.createdTimestamp > LATE_POST_MILLISECONDS) return
    const member = message.member
    this.#postIds.set(message.id, await this.#send(channel, {
      name: webhookName(
        member?.displayName ?? '', message.author.displayName, message.author.username,
      ),
      avatar: (member ?? message.author).displayAvatarURL({ size: 128 }),
    }, contentWith))
    if (this.#postIds.size > REMEMBERED_POSTS) {
      this.#postIds.delete(this.#postIds.keys().next().value!)
    }
  }

  async #remove(channel: GuildTextBasedChannel, messageId: string): Promise<void> {
    const existing = await this.#findPost(channel, messageId)
    if (!existing) return
    this.#postIds.delete(messageId)
    try {
      await this.#withWebhook(channel, (webhook) => (
        webhook.deleteMessage(existing, channel.isThread() ? channel.id : undefined)
      ))
    } catch (error) {
      if (!isUnknown(error, RESTJSONErrorCodes.UnknownMessage)) throw error
    }
  }

  /** Posts what someone said in a voice channel, in that channel's own chat. */
  async showSpeech(
    channel: VoiceChannel, member: GuildMember, translation: SpokenTranslation,
  ): Promise<void> {
    this.#spoken.set(await this.#send(channel, {
      name: webhookName(member.displayName, member.user.displayName, member.user.username),
      avatar: member.displayAvatarURL({ size: 128 }),
    }, (icon) => formatSpeech(translation, icon)), translation.spoken)
    if (this.#spoken.size > REMEMBERED_POSTS) this.#spoken.delete(this.#spoken.keys().next().value!)
  }

  /** The speaker's own words, when a message is the translation of something they said. */
  spokenWords(messageId: string): string | null {
    return this.#spoken.get(messageId) ?? null
  }

  of(message: Message<true>): TranslationPost {
    return {
      show: (translations) => this.#inOrder(message.id, () => this.#show(message, translations)),
      remove: () => this.#inOrder(message.id, () => this.#remove(message.channel, message.id)),
    }
  }

  /** For a deleted message, of which only the ID may be left. */
  ofDeleted(channel: GuildTextBasedChannel, messageId: string): TranslationPost {
    return {
      show: () => Promise.resolve(),
      remove: () => this.#inOrder(messageId, () => this.#remove(channel, messageId)),
    }
  }
}
