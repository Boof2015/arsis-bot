import assert from 'node:assert/strict'
import test from 'node:test'
import { Segmenter } from '../src/voice/segmenter.js'
import { SAMPLE_RATE } from '../src/voice/vad.js'

/** Loud samples count as speech here. */
const loud = async (window: Float32Array): Promise<number> => (window.some((sample) => sample > 0.5) ? 1 : 0)
const sound = (seconds: number, level: number): Float32Array => (
  new Float32Array(Math.round(seconds * SAMPLE_RATE)).fill(level)
)
const speech = (seconds: number) => sound(seconds, 1)
const silence = (seconds: number) => sound(seconds, 0)

async function split(...parts: Float32Array[]): Promise<number[]> {
  const lengths: number[] = []
  const segmenter = new Segmenter(loud, (samples) => lengths.push(samples.length / SAMPLE_RATE))
  for (const part of parts) {
    // Discord sends 20 ms at a time.
    for (let start = 0; start < part.length; start += 320) void segmenter.add(part.slice(start, start + 320))
  }
  await segmenter.end()
  return lengths
}

function near(actual: number | undefined, expected: number): void {
  assert.ok(actual !== undefined && Math.abs(actual - expected) < 0.1, `${actual} isn’t about ${expected}`)
}

test('keeps a sentence together over short pauses and splits at long ones', async () => {
  const lengths = await split(speech(1), silence(0.4), speech(1), silence(1), speech(2))
  assert.equal(lengths.length, 2)
  // Includes 0.2s after the last word, and 0.3s before the first one of the second.
  near(lengths[0], 2.6)
  near(lengths[1], 2.3)
})

test('ignores silence, coughs and clicks', async () => {
  assert.deepEqual(await split(silence(3), speech(0.2), silence(2)), [])
})

test('translates someone who keeps talking at the next short pause', async () => {
  const lengths = await split(speech(9), silence(0.3), speech(3))
  assert.equal(lengths.length, 2)
  near(lengths[0], 9.2)
})

test('never waits longer than 20 seconds', async () => {
  const lengths = await split(speech(45))
  assert.equal(lengths.length, 3)
  near(lengths[0], 20)
})

test('starts over after the detector fails', async (context) => {
  context.mock.method(console, 'error', () => undefined)
  let calls = 0
  const heard: number[] = []
  const segmenter = new Segmenter(async (window) => {
    calls += 1
    if (calls === 3) throw new Error('detector failed')
    return loud(window)
  }, (samples) => heard.push(samples.length))
  await segmenter.add(speech(1))
  await segmenter.add(speech(1))
  await segmenter.end()
  assert.equal(heard.length, 1)
})
