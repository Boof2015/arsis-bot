import { readFile } from 'node:fs/promises'
import { parse } from 'yaml'
import { loadConfig, loadLocalEnvironment } from '../config.js'
import { CascadeDetector, loadGuesser } from '../translation/detect.js'
import { ENGLISH } from '../translation/languages.js'
import { LlamaServer } from '../translation/model.js'

/** The lowest rates that still pass, just under those measured on 2027-01-01. */
const MINIMUM_ENGLISH_KEPT = 0.94
const MINIMUM_NOTICED = 0.95
const MINIMUM_RIGHT_LANGUAGE = 0.85

loadLocalEnvironment()
const { translationModelUrl } = loadConfig({ requireDiscord: false })
if (!translationModelUrl) throw new Error('Set TRANSLATION_MODEL_URL to where llama-server runs.')

const samples = parse(await readFile('test/languages.yml', 'utf8')) as Record<string, unknown[]>
const detector = new CascadeDetector(await loadGuesser(), new LlamaServer(translationModelUrl))
const totals = { english: 0, kept: 0, other: 0, noticed: 0, right: 0 }
for (const [language, texts] of Object.entries(samples)) {
  for (const text of texts.map(String)) {
    const detected = await detector.detect(text)
    if (language === ENGLISH) {
      totals.english += 1
      if (detected === null || detected === ENGLISH) totals.kept += 1
    } else if (detected !== null) {
      // Laughter and the like is left alone on purpose, so it isn't scored.
      totals.other += 1
      if (detected !== ENGLISH) totals.noticed += 1
      if (detected === language) totals.right += 1
    }
    if (detected !== null && detected !== language) console.info(`${language} → ${detected}  ${text}`)
  }
}

let passed = true
for (const [label, count, total, minimum] of [
  ['English left alone', totals.kept, totals.english, MINIMUM_ENGLISH_KEPT],
  ['Other languages noticed', totals.noticed, totals.other, MINIMUM_NOTICED],
  ['Right language', totals.right, totals.other, MINIMUM_RIGHT_LANGUAGE],
] as const) {
  const ok = count / total >= minimum
  passed &&= ok
  console.info(`${label.padEnd(24)} ${count}/${total} (floor ${(100 * minimum).toFixed(0)}%)${ok ? '' : ' FAIL'}`)
}
if (!passed) process.exitCode = 1
