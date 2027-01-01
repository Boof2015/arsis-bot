import assert from 'node:assert/strict'
import test, { type TestContext } from 'node:test'
import { Client } from 'discord.js'
import { registerCommands } from '../src/discord/registerCommands.js'

function fakeClient(context: TestContext, guilds: Record<string, string>, failure?: Error) {
  const logged: string[] = []
  for (const level of ['info', 'warn', 'error'] as const) {
    context.mock.method(console, level, (...parts: unknown[]) => { logged.push(parts.join(' ')) })
  }
  const requests: Array<{ route: string; names: string[] }> = []
  const client = {
    application: { id: '42' },
    options: { rest: { api: 'https://discord.com/api', version: '10' } },
    guilds: { cache: new Map(Object.entries(guilds).map(([id, name]) => [id, { id, name }])) },
    rest: {
      put: async (route: string, { body }: { body: Array<{ name: string }> }) => {
        if (failure) throw failure
        requests.push({ route, names: body.map(({ name }) => name) })
      },
    },
    generateInvite: Client.prototype.generateInvite,
  } as unknown as Client<true>
  return { client, requests, log: () => logged.join('\n') }
}

test('registers in the chosen server, or everywhere', async (context) => {
  const { client, requests, log } = fakeClient(context, { 7: 'Test server' })
  await registerCommands(client, '7')
  await registerCommands(client, null)
  assert.deepEqual(requests.map(({ route }) => route), [
    '/applications/42/guilds/7/commands', '/applications/42/commands', '/applications/42/guilds/7/commands',
  ])
  assert.deepEqual(requests[0]?.names, ['Translate', 'wiki', 'Search the Wikis', 'arsis'])
  assert.deepEqual(requests[2]?.names, [], 'the server’s own copy goes, so nothing shows twice')
  assert.match(log(), /Registered 4 commands in Test server/)
})

test('explains a wrong server ID, with a working invite link', async (context) => {
  const { client, requests, log } = fakeClient(context, { 7: 'Test server' })
  await registerCommands(client, '8')
  assert.equal(requests.length, 0)
  assert.match(log(), /isn't in the server set as DISCORD_GUILD_ID \(8\)/)
  const link = new URL(/https:\/\/\S+/.exec(log())![0])
  assert.equal(link.searchParams.get('client_id'), '42')
  assert.equal(link.searchParams.get('scope'), 'bot applications.commands')
})

test('a failed registration is reported but doesn’t stop the bot', async (context) => {
  const { client, log } = fakeClient(context, { 7: 'Test server' }, new Error('Missing Access'))
  await registerCommands(client, '7')
  assert.match(log(), /Commands not registered[\s\S]*Missing Access/)
})
