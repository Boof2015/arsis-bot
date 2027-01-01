import {
  ApplicationCommandType,
  ChannelType,
  ContextMenuCommandBuilder,
  InteractionContextType,
  Locale,
  PermissionFlagsBits,
  SlashCommandBuilder,
} from 'discord.js'
import { WIKI_PRODUCTS } from '../wiki/products.js'

export const WIKI_COMMAND = 'wiki'
export const WIKI_MESSAGE_COMMAND = 'Search the Wikis'
export const TRANSLATE_COMMAND = 'Translate'
export const ADMIN_COMMAND = 'arsis'

/** For the people who need it most, the menu should be readable too. */
const TRANSLATE_NAMES = {
  [Locale.ChineseCN]: '翻译',
  [Locale.ChineseTW]: '翻譯',
  [Locale.Dutch]: 'Vertalen',
  [Locale.French]: 'Traduire',
  [Locale.German]: 'Übersetzen',
  [Locale.Indonesian]: 'Terjemahkan',
  [Locale.Italian]: 'Traduci',
  [Locale.Japanese]: '翻訳',
  [Locale.Korean]: '번역',
  [Locale.Polish]: 'Przetłumacz',
  [Locale.PortugueseBR]: 'Traduzir',
  [Locale.Russian]: 'Перевести',
  [Locale.SpanishES]: 'Traducir',
  [Locale.SpanishLATAM]: 'Traducir',
  [Locale.Swedish]: 'Översätt',
  [Locale.Turkish]: 'Çevir',
  [Locale.Ukrainian]: 'Перекласти',
  [Locale.Vietnamese]: 'Dịch',
}

/** Channels that can have a webhook. Threads follow the channel they are in. */
export const TRANSLATABLE_CHANNELS = [
  ChannelType.GuildText,
  ChannelType.GuildAnnouncement,
  ChannelType.GuildForum,
  ChannelType.GuildVoice,
] as const

function wikiCommand() {
  const command = new SlashCommandBuilder()
    .setName(WIKI_COMMAND)
    .setDescription('Find the most relevant section of a user guide')
  for (const product of WIKI_PRODUCTS) {
    command.addSubcommand((subcommand) => subcommand
      .setName(product.id)
      .setDescription(`Find the most relevant section of the ${product.name} user guide`)
      .addStringOption((option) => option
        .setName('question')
        .setDescription(`What do you want to find in the ${product.label}?`)
        .setRequired(true)
        .setMinLength(2)
        .setMaxLength(1_000)))
  }
  return command
}

function adminCommand() {
  return new SlashCommandBuilder()
    .setName(ADMIN_COMMAND)
    .setDescription('Manage Arsis')
    .setContexts(InteractionContextType.Guild)
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .addSubcommand((command) => command
      .setName('status')
      .setDescription('Show the bot, Wiki indexes, and maintenance status'))
    .addSubcommand((command) => command
      .setName('refresh')
      .setDescription('Pull both Wikis and rebuild their search indexes'))
    .addSubcommand((command) => command
      .setName('inspect')
      .setDescription('Show retrieval diagnostics for a question')
      .addStringOption((option) => option
        .setName('question')
        .setDescription('Question to inspect')
        .setRequired(true)
        .setMinLength(2)
        .setMaxLength(1_000))
      .addStringOption((option) => option
        .setName('wiki')
        .setDescription('Search only this Wiki, as /wiki does. Otherwise, as a mention does')
        .addChoices(...WIKI_PRODUCTS.map(({ id, name }) => ({ name, value: id })))))
    .addSubcommand((command) => command
      .setName('translate')
      .setDescription('Turn automatic translation on or off in a channel')
      .addStringOption((option) => option
        .setName('state')
        .setDescription('On or off')
        .setRequired(true)
        .addChoices({ name: 'on', value: 'on' }, { name: 'off', value: 'off' }))
      .addChannelOption((option) => option
        .setName('channel')
        .setDescription('This channel, unless you pick another')
        .addChannelTypes(...TRANSLATABLE_CHANNELS)))
    .addSubcommand((command) => command
      .setName('voice')
      .setDescription('Translate what people say in a voice channel, in its chat')
      .addStringOption((option) => option
        .setName('state')
        .setDescription('On or off now, or auto to join on my own whenever someone is in that channel')
        .setRequired(true)
        .addChoices(
          { name: 'on', value: 'on' }, { name: 'off', value: 'off' }, { name: 'auto', value: 'auto' },
        ))
      .addChannelOption((option) => option
        .setName('channel')
        .setDescription('The voice channel you’re in, unless you pick another')
        .addChannelTypes(ChannelType.GuildVoice)))
    .addSubcommand((command) => command
      .setName('pause')
      .setDescription('Temporarily stop public Wiki searches')
      .addIntegerOption((option) => option
        .setName('minutes')
        .setDescription('Automatically resume after this many minutes')
        .setMinValue(1)
        .setMaxValue(10_080))
      .addStringOption((option) => option
        .setName('reason')
        .setDescription('Optional maintenance message for users')
        .setMaxLength(200)))
    .addSubcommand((command) => command
      .setName('resume')
      .setDescription('Resume public Wiki searches'))
}

export function createCommandDefinitions() {
  return [
    new ContextMenuCommandBuilder()
      .setName(TRANSLATE_COMMAND)
      .setNameLocalizations(TRANSLATE_NAMES)
      .setType(ApplicationCommandType.Message),
    wikiCommand(),
    new ContextMenuCommandBuilder()
      .setName(WIKI_MESSAGE_COMMAND)
      .setType(ApplicationCommandType.Message),
    adminCommand(),
  ] as const
}

export function commandPayloads(guildScoped: boolean): Array<Record<string, unknown>> {
  return createCommandDefinitions().map((command) => {
    const payload = command.toJSON() as unknown as Record<string, unknown>
    if (!guildScoped) return payload
    const guildPayload = { ...payload }
    delete guildPayload.contexts
    delete guildPayload.integration_types
    return guildPayload
  })
}
