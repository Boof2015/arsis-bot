import assert from 'node:assert/strict'
import test from 'node:test'
import { PersonalityLinePicker } from '../src/discord/personality.js'

test('selects from the approved high-confidence result lines', () => {
  const picker = new PersonalityLinePicker()
  assert.equal(picker.pick('highResult', () => 0), 'Yep — this should be the one:')
  assert.equal(picker.pick('highResult', () => 0), 'The Wiki has spoken:')
  assert.equal(picker.pick('highResult', () => 0.999), 'Behold: documentation.')
})

test('does not immediately repeat a personality line', () => {
  const picker = new PersonalityLinePicker()
  assert.notEqual(picker.pick('noResult', () => 0), picker.pick('noResult', () => 0))
})

test('uses the configured weights when there is no previous line', () => {
  const pick = (random: number) => new PersonalityLinePicker().pick('noResult', () => random)
  assert.equal(pick(0.49), 'I couldn’t pin that one down.')
  assert.equal(pick(0.51), 'I checked under the couch. Nothing.')
  assert.equal(pick(0.9), 'The Wiki has no idea what you’re talking about. Neither do I.')
})

test('a bare mention offers help with both products', () => {
  const picker = new PersonalityLinePicker()
  assert.equal(
    picker.pick('bareMention', () => 0.999),
    'Ask me something. Preferably about Astra or Prism.',
  )
})
