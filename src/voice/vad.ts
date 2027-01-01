import { AutoModel, env, PretrainedConfig, Tensor } from '@huggingface/transformers'

export const SAMPLE_RATE = 16_000
/** Silero judges 32 ms at a time, with the 4 ms before it as a lead-in. */
export const WINDOW_SAMPLES = 512
const CONTEXT_SAMPLES = 64

const REPOSITORY = 'onnx-community/silero-vad'
const REVISION = 'e71cae966052b992a7eca6b17738916ce0eca4ec'

/** How likely it is, from 0 to 1, that someone is talking in this window. */
export type SpeechProbability = (window: Float32Array) => Promise<number>

type SileroModel = (inputs: { input: Tensor; sr: Tensor; state: Tensor }) => Promise<{
  output: Tensor
  stateN: Tensor
}>

/** Loads Silero VAD. Each call to the result starts listening to one more person. */
export async function loadVoiceDetector(cacheDirectory: string): Promise<() => SpeechProbability> {
  env.cacheDir = cacheDirectory
  const model = await AutoModel.from_pretrained(REPOSITORY, {
    revision: REVISION,
    dtype: 'fp32',
    device: 'cpu',
    // The repository has no config file of its own.
    config: new PretrainedConfig({ model_type: 'custom' }),
    // It's tiny, and the cores are needed for the big models.
    session_options: { intraOpNumThreads: 1, interOpNumThreads: 1 },
  }) as unknown as SileroModel
  const sampleRate = new Tensor('int64', [BigInt(SAMPLE_RATE)], [])

  return () => {
    let state = new Tensor('float32', new Float32Array(2 * 128), [2, 1, 128])
    const input = new Float32Array(CONTEXT_SAMPLES + WINDOW_SAMPLES)
    return async (window) => {
      input.copyWithin(0, WINDOW_SAMPLES)
      input.set(window, CONTEXT_SAMPLES)
      const { output, stateN } = await model({
        input: new Tensor('float32', input, [1, input.length]), sr: sampleRate, state,
      })
      state = stateN
      return Number(output.data[0])
    }
  }
}
