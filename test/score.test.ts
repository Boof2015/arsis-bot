import assert from 'node:assert/strict'
import test from 'node:test'
import { scoreQuery } from '../src/evaluation/score.js'

test('a page with the same name in the other Wiki does not count', () => {
  const score = scoreQuery(
    [{ wiki: 'prism', id: 'Troubleshooting' }, { wiki: 'astra', id: 'Troubleshooting#audio' }],
    'astra',
    ['Troubleshooting'],
  )
  assert.deepEqual(score, {
    topOne: false, topThree: false, pageTopOne: false, pageTopThree: true, wiki: false,
  })
})

test('an unrelated question passes only when nothing is returned', () => {
  assert.equal(scoreQuery([], 'astra', []).topOne, true)
  assert.equal(scoreQuery([{ wiki: 'astra', id: 'Home' }], 'astra', []).topThree, false)
})
