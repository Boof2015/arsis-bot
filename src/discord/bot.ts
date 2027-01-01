import {
  Client,
  Events,
  GatewayIntentBits,
  MessageFlags,
  Partials,
  type ChatInputCommandInteraction,
  type Message,
  type MessageContextMenuCommandInteraction,
} from 'discord.js'
import type { MaintenanceMode, MaintenanceStatus } from '../app/maintenanceMode.js'
import type { WikiLibrary } from '../app/wikiLibrary.js'
import type { BotConfig } from '../config.js'
import { isWikiId, type WikiId } from '../wiki/products.js'
import { runAdminCommand } from './adminCommand.js'
import { ADMIN_COMMAND, TRANSLATE_COMMAND, WIKI_COMMAND, WIKI_MESSAGE_COMMAND } from './commands.js'
import { discordTimestamp } from './format.js'
import { queryFromMention } from './mention.js'
import { registerCommands } from './registerCommands.js'
import { personalityLines } from './personality.js'
import { renderWikiResponse } from './renderResponse.js'
import type { DiscordTranslation } from './translation.js'
import type { DiscordVoice } from './voice.js'

function maintenanceMessage(status: MaintenanceStatus): string {
  let message = 'Wiki searches are taking a quick maintenance break.'
  if (status.reason) message += `\nReason: ${status.reason}`
  message += status.resumeAt
    ? ` They’ll be back automatically ${discordTimestamp(status.resumeAt, 'R')}.`
    : ' Try again shortly.'
  return message
}

async function runSearch(
  interaction: ChatInputCommandInteraction | MessageContextMenuCommandInteraction,
  library: WikiLibrary,
  maintenance: MaintenanceMode,
  query: string,
  wikiId: WikiId | null,
): Promise<void> {
  const maintenanceStatus = await maintenance.status()
  if (maintenanceStatus.paused) {
    await interaction.reply({
      content: maintenanceMessage(maintenanceStatus),
      flags: MessageFlags.Ephemeral,
      allowedMentions: { parse: [] },
    })
    return
  }
  if (!query.trim()) {
    await interaction.reply({
      content: 'That message isn’t giving me much to search.',
      flags: MessageFlags.Ephemeral,
      allowedMentions: { parse: [] },
    })
    return
  }

  await interaction.deferReply()
  try {
    await interaction.editReply(renderWikiResponse(await library.search(query, 3, wikiId)))
  } catch (error) {
    console.error('Wiki search failed.', error)
    await interaction.editReply({
      content: personalityLines.pick('error'),
      allowedMentions: { parse: [] },
    })
  }
}

async function runMentionSearch(
  message: Message,
  library: WikiLibrary,
  maintenance: MaintenanceMode,
  query: string,
): Promise<void> {
  const allowedMentions = { parse: [], repliedUser: false }
  const maintenanceStatus = await maintenance.status()
  if (maintenanceStatus.paused) {
    await message.reply({ content: maintenanceMessage(maintenanceStatus), allowedMentions })
    return
  }
  if (!query) {
    await message.reply({ content: personalityLines.pick('bareMention'), allowedMentions })
    return
  }

  if ('sendTyping' in message.channel) {
    void message.channel.sendTyping().catch(() => undefined)
  }
  try {
    const rendered = renderWikiResponse(await library.search(query, 3))
    await message.reply({
      ...(typeof rendered.content === 'string' ? { content: rendered.content } : {}),
      ...(rendered.embeds ? { embeds: rendered.embeds } : {}),
      ...(rendered.components ? { components: rendered.components } : {}),
      allowedMentions,
    })
  } catch (error) {
    console.error('Mentioned Wiki search failed.', error)
    await message.reply({ content: personalityLines.pick('error'), allowedMentions })
  }
}

/** Discord can refuse any reply, and an unhandled rejection would end the process. */
function inBackground(task: Promise<void>, description: string): void {
  task.catch((error) => console.error(`${description} failed.`, error))
}

export async function startDiscordBot(
  config: BotConfig,
  library: WikiLibrary,
  maintenance: MaintenanceMode,
  translation: DiscordTranslation | null,
  voice: DiscordVoice | null,
): Promise<Client> {
  const startedAt = new Date()
  const client = new Client({
    intents: [
      GatewayIntentBits.Guilds,
      GatewayIntentBits.GuildMessages,
      // Privileged. Only translation reads messages that don't mention the bot.
      ...(translation ? [GatewayIntentBits.MessageContent] : []),
      // Reports new emoji, so the translation icon can change without a restart.
      ...(translation ? [GatewayIntentBits.GuildExpressions] : []),
      ...(voice ? [GatewayIntentBits.GuildVoiceStates] : []),
    ],
    // Without these, edits and deletions of older messages are never reported.
    partials: translation ? [Partials.Message] : [],
  })

  client.once(Events.ClientReady, (readyClient) => {
    console.info(`Discord connected as ${readyClient.user.tag}.`)
    translation?.listen(readyClient)
    voice?.listen(readyClient)
    inBackground(registerCommands(readyClient, config.discordGuildId), 'Command registration')
  })
  client.on(Events.Error, (error) => console.error('Discord client error.', error))

  client.on(Events.InteractionCreate, (interaction) => {
    if (interaction.isChatInputCommand() && interaction.commandName === ADMIN_COMMAND) {
      inBackground(
        runAdminCommand(interaction, library, maintenance, translation?.settings ?? null, voice, startedAt),
        'Admin command',
      )
      return
    }

    if (interaction.isMessageContextMenuCommand() && interaction.commandName === TRANSLATE_COMMAND) {
      inBackground(
        translation
          ? translation.translateFor(interaction)
          : interaction.reply({
            content: 'Translation isn’t set up on this bot.', flags: MessageFlags.Ephemeral,
          }).then(() => undefined),
        'Translate command',
      )
      return
    }

    if (interaction.isChatInputCommand() && interaction.commandName === WIKI_COMMAND) {
      const wiki = interaction.options.getSubcommand()
      const query = interaction.options.getString('question', true)
      inBackground(
        runSearch(interaction, library, maintenance, query, isWikiId(wiki) ? wiki : null),
        'Wiki command',
      )
      return
    }

    if (
      interaction.isMessageContextMenuCommand()
      && interaction.commandName === WIKI_MESSAGE_COMMAND
    ) {
      const messageText = [
        interaction.targetMessage.content,
        ...interaction.targetMessage.embeds.flatMap((embed) => [embed.title, embed.description]),
      ].filter((value): value is string => Boolean(value)).join('\n')
      inBackground(
        runSearch(interaction, library, maintenance, messageText, null),
        'Wiki message command',
      )
    }
  })

  client.on(Events.MessageCreate, (message) => {
    if (message.author.bot || !client.user || !message.mentions.users.has(client.user.id)) return
    const query = queryFromMention(message.content, client.user.id)
    if (query === null) return
    inBackground(runMentionSearch(message, library, maintenance, query), 'Wiki mention')
  })

  await client.login(config.discordToken)
  return client
}
