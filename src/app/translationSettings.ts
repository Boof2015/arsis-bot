import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'

interface SettingsFile {
  version: 1
  channels: string[]
}

function isSettingsFile(value: unknown): value is SettingsFile {
  return typeof value === 'object' && value !== null
    && 'version' in value && value.version === 1
    && 'channels' in value && Array.isArray(value.channels)
    && value.channels.every((id) => typeof id === 'string')
}

/** Which channels are translated automatically. None are until someone turns one on. */
export class TranslationSettings {
  #saving: Promise<void> = Promise.resolve()

  private constructor(
    private readonly filePath: string,
    readonly channels: Set<string>,
  ) {}

  static async open(filePath: string): Promise<TranslationSettings> {
    let source: string
    try {
      source = await readFile(filePath, 'utf8')
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
      return new TranslationSettings(filePath, new Set())
    }
    const value: unknown = JSON.parse(source)
    if (!isSettingsFile(value)) throw new Error(`${filePath} is not a translation settings file.`)
    return new TranslationSettings(filePath, new Set(value.channels))
  }

  isOn(channelId: string): boolean {
    return this.channels.has(channelId)
  }

  async set(channelId: string, on: boolean): Promise<void> {
    if (on) this.channels.add(channelId)
    else this.channels.delete(channelId)
    const save = async (): Promise<void> => {
      const contents: SettingsFile = { version: 1, channels: [...this.channels] }
      await mkdir(dirname(this.filePath), { recursive: true })
      const temporaryPath = `${this.filePath}.tmp`
      await writeFile(temporaryPath, `${JSON.stringify(contents, null, 2)}\n`, 'utf8')
      await rename(temporaryPath, this.filePath)
    }
    this.#saving = this.#saving.then(save, save)
    return this.#saving
  }
}
