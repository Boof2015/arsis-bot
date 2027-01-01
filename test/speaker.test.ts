import assert from 'node:assert/strict'
import test from 'node:test'
import OpusScript from 'opusscript'
import { Speaker } from '../src/voice/speaker.js'
import { SAMPLE_RATE } from '../src/voice/vad.js'

const wait = (milliseconds: number) => new Promise((resolve) => { setTimeout(resolve, milliseconds) })

test('turns Discord’s 48 kHz stereo packets into 16 kHz speech, and survives damaged ones', async () => {
  const encoder = new OpusScript(48_000, 2, OpusScript.Application.VOIP)
  const heard: Float32Array[] = []
  const speaker = new Speaker(async () => 1, (samples) => heard.push(samples))
  for (let packet = 0; packet < 50; packet += 1) {
    const pcm = Buffer.alloc(960 * 4)
    for (let index = 0; index < 960; index += 1) {
      const level = Math.round(12_000 * Math.sin(2 * Math.PI * 440 * (packet * 960 + index) / 48_000))
      pcm.writeInt16LE(level, index * 4)
      pcm.writeInt16LE(level, index * 4 + 2)
    }
    speaker.hear(Buffer.from(encoder.encode(pcm, 960)))
    if (packet === 20) speaker.hear(Buffer.from([0xff, 0xff, 0xff]))
  }
  await wait(900)
  speaker.stop()
  encoder.delete()
  assert.equal(heard.length, 1)
  const [samples] = heard
  assert.ok(Math.abs(samples!.length / SAMPLE_RATE - 1) < 0.1)
  let crossings = 0
  for (let index = 1; index < samples!.length; index += 1) {
    if (samples![index - 1]! < 0 && samples![index]! >= 0) crossings += 1
  }
  assert.ok(Math.abs(crossings / (samples!.length / SAMPLE_RATE) - 440) < 15, 'the pitch stayed the same')
})
