export type WikiId = 'astra' | 'prism'

export interface WikiProduct {
  id: WikiId
  name: string
  label: string
  accentColor: number
  remoteUrl: string
  baseUrl: string
  aliasesFile: string
}

export const WIKI_PRODUCTS: readonly WikiProduct[] = [
  {
    id: 'astra',
    name: 'Astra',
    label: 'Astra Wiki',
    accentColor: 0x8b5cf6,
    remoteUrl: 'https://github.com/Boof2015/astra.wiki.git',
    baseUrl: 'https://github.com/Boof2015/astra/wiki',
    aliasesFile: 'config/astra-aliases.yml',
  },
  {
    id: 'prism',
    name: 'Prism',
    label: 'Prism Wiki',
    accentColor: 0x22d3ee,
    remoteUrl: 'https://github.com/Boof2015/prism.wiki.git',
    baseUrl: 'https://github.com/Boof2015/prism/wiki',
    aliasesFile: 'config/prism-aliases.yml',
  },
]

export function isWikiId(value: string | null | undefined): value is WikiId {
  return WIKI_PRODUCTS.some((product) => product.id === value)
}

/** The wiki a question names, or null when it names neither or both. */
export function wikiNamedIn(query: string): WikiId | null {
  const named = WIKI_PRODUCTS.filter((product) => (
    new RegExp(`(?<![\\p{L}\\p{N}_])${product.name}(?![\\p{L}\\p{N}_])`, 'iu').test(query)
  ))
  return named.length === 1 ? named[0]!.id : null
}
