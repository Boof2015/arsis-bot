import {
  ChannelType,
  MessageFlags,
  PermissionFlagsBits,
  type ChatInputCommandInteraction,
  type GuildBasedChannel,
} from 'discord.js'
import type { MaintenanceMode } from '../app/maintenanceMode.js'
import type { TranslationSettings } from '../app/translationSettings.js'
import type { WikiLibrary, WikiLibraryStatus } from '../app/wikiLibrary.js'
import type { RankedWikiResult } from '../search/types.js'
import { isWikiId } from '../wiki/products.js'
import { TRANSLATABLE_CHANNELS } from './commands.js'
import { discordTimestamp } from './format.js'
import type { DiscordVoice } from './voice.js'

function formatScore(value: number | null): string {
  return value === null ? '—' : value.toFixed(3)
}

function resultPath(result: RankedWikiResult): string {
  if (result.exactBoost >= 10) return 'exact override'
  if (result.semanticRank !== null) return 'semantic'
  return 'lexical fallback'
}

function wikiStatusLine({ wiki, ...status }: WikiLibraryStatus): string {
  if (!status.refreshedAt) return `**${wiki.label}:** not ready`
  return `**${wiki.label}:** ${status.chunkCount} sections at \`${status.commit?.slice(0, 12) ?? 'unknown'}\`, `
    + `${status.semanticEnabled ? 'EmbeddingGemma + lexical overrides' : 'lexical fallback only'}, `
    + `refreshed ${discordTimestamp(status.refreshedAt, 'R')}`
}

const TRANSLATION_PERMISSIONS = [
  ['View Channel', PermissionFlagsBits.ViewChannel],
  ['Read Message History', PermissionFlagsBits.ReadMessageHistory],
  ['Manage Webhooks', PermissionFlagsBits.ManageWebhooks],
] as const

async function translateText(
  interaction: ChatInputCommandInteraction<'cached'>,
  settings: TranslationSettings | null,
): Promise<string> {
  if (!settings) return 'Translation isn’t set up on this bot. It needs `TRANSLATION_MODEL_URL`.'
  const here = interaction.channel?.isThread() ? interaction.channel.parent : interaction.channel
  const channel: GuildBasedChannel | null = interaction.options.getChannel('channel') ?? here
  if (!channel || !TRANSLATABLE_CHANNELS.some((type) => type === channel.type)) {
    return 'I can’t translate in that kind of channel.'
  }
  if (interaction.options.getString('state', true) === 'off') {
    await settings.set(channel.id, false)
    return `Automatic translation is off in <#${channel.id}>.`
  }
  const granted = channel.permissionsFor(interaction.client.user)
  const missing = TRANSLATION_PERMISSIONS.filter(([, permission]) => !granted?.has(permission))
  if (missing.length > 0) {
    return `I need ${missing.map(([name]) => `**${name}**`).join(' and ')} in <#${channel.id}> first.`
  }
  await settings.set(channel.id, true)
  return `Automatic translation is on in <#${channel.id}> and its threads.`
}

const VOICE_PERMISSIONS = [
  ['View Channel', PermissionFlagsBits.ViewChannel],
  ['Connect', PermissionFlagsBits.Connect],
  ['Send Messages', PermissionFlagsBits.SendMessages],
  ['Manage Webhooks', PermissionFlagsBits.ManageWebhooks],
] as const

async function voiceText(
  interaction: ChatInputCommandInteraction<'cached'>,
  voice: DiscordVoice | null,
): Promise<string> {
  if (!voice) return 'Voice translation isn’t set up on this bot. It needs `SPEECH_MODEL_URL`.'
  const state = interaction.options.getString('state', true)
  if (state === 'off') {
    const auto = voice.autoChannelIn(interaction.guild)
    if (auto) await voice.setAutoChannel(interaction.guild, null)
    const left = voice.leave(interaction.guild.id)
    if (auto) return `Voice translation is off, and I won’t join <#${auto.id}> on my own anymore.`
    return left ? 'I’ve left the voice channel.' : 'I’m not in a voice channel.'
  }
  const channel = interaction.options.getChannel('channel', false, [ChannelType.GuildVoice])
    ?? interaction.member.voice.channel ?? interaction.channel
  if (channel?.type !== ChannelType.GuildVoice) return 'Join a voice channel first, or pick one.'
  const granted = channel.permissionsFor(interaction.client.user)
  const missing = VOICE_PERMISSIONS.filter(([, permission]) => !granted?.has(permission))
  if (missing.length > 0) {
    return `I need ${missing.map(([name]) => `**${name}**`).join(' and ')} in <#${channel.id}> first.`
  }
  if (state === 'auto') {
    await voice.setAutoChannel(interaction.guild, channel)
    return `I’ll join <#${channel.id}> on my own whenever someone is in it, and leave when it’s empty.`
  }
  await voice.join(channel)
  return `I’m translating <#${channel.id}> into English, in its chat. I leave when everyone else does.`
}

function voiceStatusLine(
  interaction: ChatInputCommandInteraction<'cached'>,
  voice: DiscordVoice | null,
): string {
  if (!voice) return '**Voice:** not set up'
  const current = voice.channelIn(interaction.guild)
  const auto = voice.autoChannelIn(interaction.guild)
  return `**Voice:** ${current ? `translating <#${current.id}>` : 'not in a voice channel'}`
    + (auto ? `, joins <#${auto.id}> on its own` : '')
}

function translationStatusLine(
  interaction: ChatInputCommandInteraction<'cached'>,
  settings: TranslationSettings | null,
): string {
  if (!settings) return '**Translation:** not set up'
  const channels = [...settings.channels].filter((id) => interaction.guild.channels.cache.has(id))
  return `**Translation:** ${channels.map((id) => `<#${id}>`).join(', ') || 'off in every channel'}`
}

async function statusText(
  interaction: ChatInputCommandInteraction<'cached'>,
  settings: TranslationSettings | null,
  voice: DiscordVoice | null,
  library: WikiLibrary,
  maintenance: MaintenanceMode,
  startedAt: Date,
): Promise<string> {
  const pause = await maintenance.status()
  const lines = [
    `**Public Wiki searches:** ${pause.paused ? 'Paused' : 'Active'}`,
    ...library.status().map(wikiStatusLine),
    translationStatusLine(interaction, settings),
    voiceStatusLine(interaction, voice),
    `**Bot started:** ${discordTimestamp(startedAt, 'R')}`,
  ]
  if (pause.paused) {
    if (pause.pausedBy) lines.push(`**Paused by:** <@${pause.pausedBy}>`)
    if (pause.pausedAt) lines.push(`**Paused:** ${discordTimestamp(pause.pausedAt, 'R')}`)
    if (pause.reason) lines.push(`**Reason:** ${pause.reason}`)
    if (pause.resumeAt) lines.push(`**Automatic resume:** ${discordTimestamp(pause.resumeAt, 'R')}`)
  }
  return lines.join('\n')
}

async function pauseText(
  interaction: ChatInputCommandInteraction,
  maintenance: MaintenanceMode,
): Promise<string> {
  const status = await maintenance.pause({
    pausedBy: interaction.user.id,
    reason: interaction.options.getString('reason'),
    durationMinutes: interaction.options.getInteger('minutes'),
  })
  console.info(`Public Wiki searches paused by ${interaction.user.tag}.`)
  return status.resumeAt
    ? `Wiki searches are paused. I’ll resume automatically ${discordTimestamp(status.resumeAt, 'R')}.`
    : 'Wiki searches are paused.'
}

async function resumeText(
  interaction: ChatInputCommandInteraction,
  maintenance: MaintenanceMode,
): Promise<string> {
  if (!await maintenance.resume()) return 'Wiki searches were already active.'
  console.info(`Public Wiki searches resumed by ${interaction.user.tag}.`)
  return 'Wiki searches are active again.'
}

async function inspectText(
  interaction: ChatInputCommandInteraction,
  library: WikiLibrary,
): Promise<string> {
  const query = interaction.options.getString('question', true)
  const wiki = interaction.options.getString('wiki')
  const response = await library.search(query, 3, isWikiId(wiki) ? wiki : null)
  const lines = [`**Confidence:** ${response.confidence}`, `**Query:** ${query.slice(0, 300)}`]
  if (response.results.length === 0) lines.push('', 'No result passed the evidence gate.')
  response.results.forEach((result, index) => {
    lines.push(
      '',
      `**${index + 1}. [${result.wiki.name}: ${result.chunk.pageTitle} › ${result.chunk.heading}](${result.chunk.url})**`,
      `\`${result.chunk.id}\``,
      `route: ${resultPath(result)} · score: ${result.score.toFixed(3)} · semantic: ${formatScore(result.semanticSimilarity)} (#${result.semanticRank ?? '—'}) · lexical: ${formatScore(result.lexicalScore)} (#${result.lexicalRank ?? '—'}) · exact: ${result.exactBoost}`,
    )
  })
  return lines.join('\n')
}

export async function runAdminCommand(
  interaction: ChatInputCommandInteraction,
  library: WikiLibrary,
  maintenance: MaintenanceMode,
  settings: TranslationSettings | null,
  voice: DiscordVoice | null,
  startedAt: Date,
): Promise<void> {
  if (!interaction.inCachedGuild() || !interaction.memberPermissions.has(PermissionFlagsBits.ManageGuild)) {
    await interaction.reply({
      content: 'You need **Manage Server** to use my admin commands.',
      flags: MessageFlags.Ephemeral,
    })
    return
  }

  await interaction.deferReply({ flags: MessageFlags.Ephemeral })
  const subcommand = interaction.options.getSubcommand()
  let content: string
  try {
    switch (subcommand) {
      case 'status':
        content = await statusText(interaction, settings, voice, library, maintenance, startedAt)
        break
      case 'refresh':
        await library.refresh(true)
        content = ['Wiki refresh complete.', ...library.status().map(wikiStatusLine)].join('\n')
        break
      case 'inspect':
        content = await inspectText(interaction, library)
        break
      case 'translate':
        content = await translateText(interaction, settings)
        break
      case 'voice':
        content = await voiceText(interaction, voice)
        break
      case 'pause':
        content = await pauseText(interaction, maintenance)
        break
      case 'resume':
        content = await resumeText(interaction, maintenance)
        break
      default:
        content = 'Unknown admin command.'
    }
  } catch (error) {
    console.error(`Admin command ${subcommand} failed.`, error)
    content = 'That admin operation failed. Check the bot logs for details.'
  }
  await interaction.editReply({ content, allowedMentions: { parse: [] } })
}
