import {
  ApplicationCommandType,
  ContextMenuCommandBuilder,
  InteractionContextType,
  PermissionFlagsBits,
  SlashCommandBuilder,
} from 'discord.js'
import { WIKI_PRODUCTS } from '../wiki/products.js'

export const WIKI_COMMAND = 'wiki'
export const WIKI_MESSAGE_COMMAND = 'Search the Wikis'
export const ADMIN_COMMAND = 'arsis'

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
