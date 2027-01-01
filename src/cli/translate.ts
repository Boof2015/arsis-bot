import { loadConfig, loadLocalEnvironment } from '../config.js'
import { CascadeDetector, loadGuesser } from '../translation/detect.js'
import { ENGLISH, languageName } from '../translation/languages.js'
import { LlamaServer } from '../translation/model.js'
import { GemmaTranslator } from '../translation/translator.js'

loadLocalEnvironment()
const { translationModelUrl } = loadConfig({ requireDiscord: false })
const texts = process.argv.slice(2).filter((argument) => !argument.startsWith('--'))
const to = process.argv.find((argument) => argument.startsWith('--to='))?.slice('--to='.length) || ENGLISH
if (!translationModelUrl || texts.length === 0) {
  console.error('Usage: npm run translate -- "message" ["another"] [--to=ja]')
  console.error('Set TRANSLATION_MODEL_URL to where llama-server runs.')
  process.exitCode = 1
} else {
  const model = new LlamaServer(translationModelUrl)
  const detector = new CascadeDetector(await loadGuesser(), model)
  const translator = new GemmaTranslator(model)
  for (const text of texts) {
    const started = performance.now()
    const from = await detector.detect(text)
    const detected = performance.now()
    const translated = from && from !== to ? await translator.translate(text, from, to) : null
    const finished = performance.now()
    console.info(`${text}\n  ${from ? languageName(from) : 'no language'} (${(detected - started).toFixed(0)} ms)`)
    console.info(`  ${translated ?? '(not translated)'} (${(finished - detected).toFixed(0)} ms)`)
  }
}
