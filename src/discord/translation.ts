import {
  Events,
  MessageFlags,
  MessageType,
  type Client,
  type Message,
  type MessageContextMenuCommandInteraction,
  type PartialMessage,
} from 'discord.js'
import type { TranslationSettings } from '../app/translationSettings.js'
import { ConversationTranslator, type ChatMessage, type WrittenText } from '../translation/conversation.js'
import type { LanguageDetector } from '../translation/detect.js'
import { languageFromLocale, nativeLanguageName } from '../translation/languages.js'
import { ExpiredError, QueueFullError } from '../translation/queue.js'
import type { Translator } from '../translation/translator.js'
import { formatTranslations, translatedMessageId } from './translationFormat.js'
import {
  homeChannelId, isTranslationPost, translationIcon, TranslationPosts,
} from './translationPosts.js'

const MAXIMUM_TEXT_LENGTH = 2_000

/** What someone wrote or said, or for a translation post, what it translates. */
async function written(message: Message, posts: TranslationPosts): Promise<WrittenText | null> {
  const spoken = posts.spokenWords(message.id)
  if (spoken) return { text: spoken }
  const originalId = isTranslationPost(message) ? translatedMessageId(message.content) : null
  const original = originalId ? await message.channel.messages.fetch(originalId) : message
  return original.content ? { text: original.content, writer: original.author.id } : null
}

async function repliedTo(message: Message, posts: TranslationPosts): Promise<WrittenText | null> {
  if (message.type !== MessageType.Reply) return null
  try {
    const replied = await message.fetchReference()
    if (replied.author.bot && !isTranslationPost(replied) && !posts.spokenWords(replied.id)) return null
    return await written(replied, posts)
  } catch {
    // Deleted, or out of reach. The reply itself can still be translated.
    return null
  }
}

function chatMessage(message: Message, posts: TranslationPosts): ChatMessage {
  return {
    id: message.id,
    text: message.content,
    writer: message.author.id,
    replied: () => repliedTo(message, posts),
  }
}

export class DiscordTranslation {
  readonly #conversation: ConversationTranslator

  constructor(
    private readonly detector: LanguageDetector,
    private readonly translator: Translator,
    readonly settings: TranslationSettings,
    private readonly posts: TranslationPosts,
  ) {
    this.#conversation = new ConversationTranslator(detector, translator)
  }

  #isWanted(message: Message): message is Message<true> {
    return message.inGuild()
      && !message.author.bot
      && message.webhookId === null
      && (message.type === MessageType.Default || message.type === MessageType.Reply)
      && message.content.length <= MAXIMUM_TEXT_LENGTH
      && this.settings.isOn(homeChannelId(message.channel))
  }

  listen(client: Client<true>): void {
    const { posts } = this
    const inBackground = (task: Promise<void>, messageId: string): void => {
      task.catch((error) => {
        if (error instanceof ExpiredError || error instanceof QueueFullError) {
          console.warn(`Skipped translating message ${messageId}: ${error.message}`)
        } else {
          console.error(`Translating message ${messageId} failed.`, error)
        }
      })
    }

    client.on(Events.MessageCreate, (message) => {
      if (!message.content || !this.#isWanted(message)) return
      inBackground(this.#conversation.created(chatMessage(message, posts), posts.of(message)), message.id)
    })

    client.on(Events.MessageUpdate, (before, after) => {
      // Discord also sends this when a link's preview loads, which isn't an edit.
      if (after.editedTimestamp === null || !this.#isWanted(after)) return
      if (!before.partial && before.content === after.content) return
      inBackground(this.#conversation.edited(chatMessage(after, posts), posts.of(after)), after.id)
    })

    const deleted = (message: Message | PartialMessage): void => {
      if (!message.inGuild() || !this.settings.isOn(homeChannelId(message.channel))) return
      inBackground(
        this.#conversation.deleted(message.id, posts.ofDeleted(message.channel, message.id)),
        message.id,
      )
    }
    client.on(Events.MessageDelete, deleted)
    client.on(Events.MessageBulkDelete, (messages) => messages.forEach((message) => deleted(message)))
  }

  /** Right-click > Translate: a private reply in the reader's own Discord language. */
  async translateFor(interaction: MessageContextMenuCommandInteraction): Promise<void> {
    await interaction.deferReply({ flags: MessageFlags.Ephemeral })
    const language = languageFromLocale(interaction.locale)
    await interaction.editReply({
      content: await this.#privateAnswer(interaction, language),
      allowedMentions: { parse: [] },
      flags: MessageFlags.SuppressEmbeds,
    })
  }

  async #privateAnswer(
    interaction: MessageContextMenuCommandInteraction,
    language: string,
  ): Promise<string> {
    try {
      const message = interaction.targetMessage
      const { text, writer } = await written(message, this.posts) ?? {
        text: message.embeds.flatMap(({ title, description }) => [title, description]).filter(Boolean).join('\n'),
      }
      const from = text ? await this.detector.detect(text, writer) : null
      if (!from) return 'There’s nothing to translate in that message.'
      const translated = from === language
        ? null
        : await this.translator.translate(text.slice(0, MAXIMUM_TEXT_LENGTH), from, language, { urgent: true })
      return translated
        ? formatTranslations([{ from, to: language, text: translated }], { icon: translationIcon(interaction.guild) })
        : `That’s already in your language (${nativeLanguageName(language)}).`
    } catch (error) {
      console.error('A private translation failed.', error)
      return 'I couldn’t translate that just now. Try again in a moment.'
    }
  }
}
