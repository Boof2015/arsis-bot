import assert from 'node:assert/strict'
import test from 'node:test'
import {
  InteractionContextType,
  PermissionFlagsBits,
  type RESTPostAPIChatInputApplicationCommandsJSONBody,
} from 'discord.js'
import {
  ADMIN_COMMAND,
  commandPayloads,
  createCommandDefinitions,
  WIKI_COMMAND,
} from '../src/discord/commands.js'

function slashCommand(name: string): RESTPostAPIChatInputApplicationCommandsJSONBody {
  const command = createCommandDefinitions().map((entry) => entry.toJSON())
    .find((entry) => entry.name === name)
  assert.ok(command)
  return command as RESTPostAPIChatInputApplicationCommandsJSONBody
}

test('offers /wiki astra and /wiki prism', () => {
  assert.deepEqual(slashCommand(WIKI_COMMAND).options?.map(({ name }) => name), ['astra', 'prism'])
})

test('limits /arsis to servers and to members who can manage them', () => {
  const command = slashCommand(ADMIN_COMMAND)
  assert.equal(command.default_member_permissions, PermissionFlagsBits.ManageGuild.toString())
  assert.deepEqual(command.contexts, [InteractionContextType.Guild])
  assert.deepEqual(
    command.options?.map(({ name }) => name),
    ['status', 'refresh', 'inspect', 'translate', 'voice', 'pause', 'resume'],
  )
})

test('omits global-only command contexts during development guild registration', () => {
  const admin = (guildScoped: boolean) => commandPayloads(guildScoped)
    .find((command) => command.name === ADMIN_COMMAND)
  assert.deepEqual(admin(false)?.contexts, [InteractionContextType.Guild])
  assert.equal(admin(true)?.contexts, undefined)
})
