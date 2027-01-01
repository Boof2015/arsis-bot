import { openLibrary, wikiArgument } from './options.js'

const query = process.argv.slice(2).filter((argument) => !argument.startsWith('--')).join(' ').trim()
if (!query) {
  console.error('Usage: npm run search -- "your question" [--semantic] [--wiki=astra|prism]')
  process.exitCode = 1
} else {
  const library = await openLibrary(process.argv.includes('--semantic'))
  const response = await library.search(query, 5, wikiArgument())
  const sections = library.status().reduce((sum, status) => sum + status.chunkCount, 0)
  console.info(`${response.confidence} confidence · ${sections} indexed sections`)
  response.results.forEach((result, index) => {
    console.info(`${index + 1}. ${result.wiki.name}: ${result.chunk.id}`)
    console.info(`   ${result.chunk.url}`)
    console.info(`   ${result.chunk.excerpt}`)
  })
}
