import { SAMPLE_RATE } from './vad.js'

export interface Transcript {
  text: string
  /** How sure the model was of its words, from 0 to 1. */
  sureness: number
}

export interface Transcriber {
  transcribe(samples: Float32Array): Promise<Transcript>
}

interface TranscriptCompletion {
  choices?: Array<{
    message?: { content?: string | null }
    logprobs?: { content?: Array<{ logprob: number }> | null } | null
  }>
}

const REQUEST_TIMEOUT_MILLISECONDS = 60_000
const MAXIMUM_OUTPUT_TOKENS = 400

export function wavFile(samples: Float32Array): Buffer {
  const header = Buffer.alloc(44)
  const bytes = samples.length * 2
  header.write('RIFF', 0)
  header.writeUInt32LE(36 + bytes, 4)
  header.write('WAVEfmt ', 8)
  header.writeUInt32LE(16, 16)
  header.writeUInt16LE(1, 20)
  header.writeUInt16LE(1, 22)
  header.writeUInt32LE(SAMPLE_RATE, 24)
  header.writeUInt32LE(SAMPLE_RATE * 2, 28)
  header.writeUInt16LE(2, 32)
  header.writeUInt16LE(16, 34)
  header.write('data', 36)
  header.writeUInt32LE(bytes, 40)
  const pcm = Int16Array.from(samples, (sample) => Math.max(-1, Math.min(1, sample)) * 32_767)
  return Buffer.concat([header, Buffer.from(pcm.buffer)])
}

/** Cohere Transcribe 2 Nano, served by llama.cpp's llama-server. */
export class CohereTranscriber implements Transcriber {
  constructor(private readonly baseUrl: string) {}

  async transcribe(samples: Float32Array): Promise<Transcript> {
    // Not /v1/audio/transcriptions: that one never says how sure the model was.
    const response = await fetch(new URL('/v1/chat/completions', this.baseUrl), {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MILLISECONDS),
      body: JSON.stringify({
        messages: [
          // Word for word, in whichever language it hears.
          { role: 'system', content: '<|verbatim|><|unklang|>' },
          {
            role: 'user',
            content: [{
              type: 'input_audio',
              input_audio: { data: wavFile(samples).toString('base64'), format: 'wav' },
            }],
          },
        ],
        temperature: 0,
        max_tokens: MAXIMUM_OUTPUT_TOKENS,
        logprobs: true,
      }),
    })
    if (!response.ok) throw new Error(`The speech model answered with HTTP ${response.status}.`)
    const choice = (await response.json() as TranscriptCompletion).choices?.[0]
    const words = choice?.logprobs?.content ?? []
    const total = words.reduce((sum, { logprob }) => sum + logprob, 0)
    return {
      text: choice?.message?.content?.trim() ?? '',
      sureness: words.length > 0 ? Math.exp(total / words.length) : 0,
    }
  }
}
