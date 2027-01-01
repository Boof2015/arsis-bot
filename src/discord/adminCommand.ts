import { MessageFlags, PermissionFlagsBits, type ChatInputCommandInteraction } from 'discord.js'
import type { MaintenanceMode } from '../app/maintenanceMode.js'
import type { WikiLibrary, WikiLibraryStatus } from '../app/wikiLibrary.js'
import type { RankedWikiResult } from '../search/types.js'
import { isWikiId } from '../wiki/products.js'
import { discordTimestamp } from './format.js'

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

async function statusText(
  library: WikiLibrary,
  maintenance: MaintenanceMode,
  startedAt: Date,
): Promise<string> {
  const pause = await maintenance.status()
  const lines = [
    `**Public Wiki searches:** ${pause.paused ? 'Paused' : 'Active'}`,
    ...library.status().map(wikiStatusLine),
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
  startedAt: Date,
): Promise<void> {
  if (!interaction.inGuild() || !interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) {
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
        content = await statusText(library, maintenance, startedAt)
        break
      case 'refresh':
        await library.refresh(true)
        content = ['Wiki refresh complete.', ...library.status().map(wikiStatusLine)].join('\n')
        break
      case 'inspect':
        content = await inspectText(interaction, library)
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
