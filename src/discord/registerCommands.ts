import { OAuth2Scopes, PermissionFlagsBits, Routes, type Client } from 'discord.js'
import { commandPayloads } from './commands.js'

/** Adds the bot with everything it needs, including its commands. */
function inviteLink(client: Client<true>): string {
  return client.generateInvite({
    scopes: [OAuth2Scopes.Bot, OAuth2Scopes.ApplicationsCommands],
    permissions: [
      PermissionFlagsBits.ViewChannel,
      PermissionFlagsBits.SendMessages,
      PermissionFlagsBits.SendMessagesInThreads,
      PermissionFlagsBits.EmbedLinks,
      PermissionFlagsBits.ReadMessageHistory,
      PermissionFlagsBits.ManageWebhooks,
      PermissionFlagsBits.Connect,
    ],
  })
}

/** Without this, a server that had its own copy of the commands would show each one twice. */
async function removeServerCopies(client: Client<true>): Promise<void> {
  for (const guild of client.guilds.cache.values()) {
    await client.rest.put(Routes.applicationGuildCommands(client.application.id, guild.id), { body: [] })
      .catch((error) => console.warn(`Couldn't check ${guild.name} for duplicate commands.`, error))
  }
}

/**
 * Registers the commands on every start, so they always match the running code.
 * A failure is only logged, because mentions and translation work without them.
 */
export async function registerCommands(client: Client<true>, guildId: string | null): Promise<void> {
  if (client.guilds.cache.size === 0) {
    console.warn(`Arsis isn't in any server yet. Invite it with ${inviteLink(client)}`)
  }
  const guild = guildId ? client.guilds.cache.get(guildId) : undefined
  if (guildId && !guild) {
    console.error(
      `Commands not registered: Arsis isn't in the server set as DISCORD_GUILD_ID (${guildId}). `
      + `Check that ID, or invite the bot with ${inviteLink(client)} and restart it.`,
    )
    return
  }

  const body = commandPayloads(guild !== undefined)
  const applicationId = client.application.id
  try {
    await client.rest.put(
      guild
        ? Routes.applicationGuildCommands(applicationId, guild.id)
        : Routes.applicationCommands(applicationId),
      { body },
    )
  } catch (error) {
    console.error(`Commands not registered. If access is missing, invite the bot again with ${inviteLink(client)}`, error)
    return
  }
  if (!guild) await removeServerCopies(client)
  console.info(
    `Registered ${body.length} commands in ${guild ? guild.name : 'every server'}. `
    + 'If they don\'t show up, restart Discord.',
  )
}
