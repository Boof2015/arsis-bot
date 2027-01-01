import assert from 'node:assert/strict'
import test from 'node:test'
import { formatTranslations, translatedMessageId, webhookName } from '../src/discord/translationFormat.js'
import { languageFromLocale, languageName } from '../src/translation/languages.js'
import { protect, wordsOf } from '../src/translation/protect.js'
import { readsTheSame, withoutAddedQuotes } from '../src/translation/translator.js'

const ICON = `<:translation:${'4'.repeat(19)}>`

test('hides everything Discord-specific from the model and puts it back exactly', () => {
  const source = 'oi <@123> <@&45> veja <#67> <a:dança:89> </wiki astra:12> <t:1767225600:R> `npm i` https://a.b/c?d=e <https://x.y>'
  const shielded = protect(source)
  assert.equal(shielded.text, 'oi <1> <2> veja <3> <a:dança:89> <4> <5> <6> <7> <8>')
  assert.equal(shielded.restore(shielded.text), source)
  assert.equal(protect('<a:dance:89> <:kek:1>').text, '<1> <2>')
})

test('leaves markers people typed themselves alone, and drops invented ones', () => {
  const shielded = protect('passo <1> com `x`')
  assert.equal(shielded.text, 'passo <1> com <2>')
  assert.equal(shielded.restore('step <1> with <2> and <9>'), 'step <1> with `x` and ')
})

test('judges language by words alone', () => {
  assert.equal(wordsOf('<@123> https://example.com/hola 😀 **tá** bom!! `code`'), 'tá bom')
  assert.equal(wordsOf('<:kek:123> 404'), '')
})

test('removes quotes the model added, but not ones from the message', () => {
  assert.equal(withoutAddedQuotes('"omg hi"', 'mds oi'), 'omg hi')
  assert.equal(withoutAddedQuotes('「やあ」', 'hey'), 'やあ')
  assert.equal(withoutAddedQuotes('"hi"', '"oi"'), '"hi"')
  assert.equal(withoutAddedQuotes('he said "hi"', 'ele disse "oi"'), 'he said "hi"')
})

test('recognizes a message that was in the target language all along', () => {
  assert.equal(readsTheSame('nah im good', "Nah, I'm good."), true)
  assert.equal(readsTheSame('el oh el', 'El oh el'), true)
  assert.equal(readsTheSame('bom dia', 'good morning'), false)
  assert.equal(readsTheSame('no', 'not'), false)
})

test('links each post to its message, so it can be found again', () => {
  const link = 'https://discord.com/channels/1/2/345'
  const post = formatTranslations([{ from: 'pl', to: 'en', text: 'one\ntwo' }], { link })
  assert.equal(post, `-# [↳](${link}) Translation from Polish\n> one\n> two`)
  assert.equal(translatedMessageId(post), '345')
  assert.equal(translatedMessageId(`-# [↳](${link}) Translation\n> from before the language was named`), '345')
  assert.equal(translatedMessageId(`-# ↳ [Translation](${link})\n> from the first version`), '345')
  assert.equal(translatedMessageId('-# ↳ Translation\n> one'), null)
  assert.equal(translatedMessageId(`look: ${link}`), null)
})

test('labels a translation for someone else in their own language', () => {
  const post = formatTranslations([{ from: 'pl', to: 'en', text: 'hi' }, { from: 'pl', to: 'ja', text: 'やあ' }])
  assert.equal(post, '-# ↳ Translation from Polish\n> hi\n-# ↳ 日本語\n> やあ')
})

test('puts the icon at the start of each quote, where posts are still recognized', () => {
  const link = 'https://discord.com/channels/1/2/345'
  const post = formatTranslations([{ from: 'pl', to: 'en', text: 'one\ntwo' }, { from: 'pl', to: 'ja', text: 'やあ' }], { link, icon: ICON })
  assert.equal(post, `-# [↳](${link}) Translation from Polish\n> ${ICON} one\n> two\n-# [↳](${link}) 日本語\n> ${ICON} やあ`)
  assert.equal(translatedMessageId(post), '345')
})

test('always fits in a Discord message', () => {
  const long = { from: 'pl', to: 'en', text: 'word '.repeat(900) }
  const lines = { from: 'pl', to: 'ja', text: 'あ\n'.repeat(1_500) }
  const link = `https://discord.com/channels/${'1'.repeat(19)}/${'2'.repeat(19)}/${'3'.repeat(19)}`
  assert.ok(formatTranslations([long], { link, icon: ICON }).length <= 2_000)
  assert.ok(formatTranslations([long, lines], { link, icon: ICON }).length <= 2_000)
})

test('picks a name Discord accepts for a webhook', () => {
  assert.equal(webhookName('Mika', 'mika_01'), 'Mika')
  assert.equal(webhookName('Discord Mod', 'mika_01'), 'mika_01')
  assert.equal(webhookName(' ', 'clyde99'), 'Translation')
  assert.equal(webhookName('x'.repeat(100)).length, 80)
})

test('maps Discord’s language setting to a language', () => {
  assert.equal(languageFromLocale('pt-BR'), 'pt')
  assert.equal(languageFromLocale('zh-CN'), 'zh')
  assert.equal(languageName(languageFromLocale('zh-TW')), 'Traditional Chinese')
  assert.equal(languageFromLocale('ja'), 'ja')
})
