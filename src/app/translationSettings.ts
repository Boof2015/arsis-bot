import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'

interface SettingsFile {
  version: 1
  channels: string[]
  /** Server to voice channel. Missing in files from before voice translation. */
  autoVoice?: Record<string, string>
}

function isSettingsFile(value: unknown): value is SettingsFile {
  return typeof value === 'object' && value !== null
    && 'version' in value && value.version === 1
    && 'channels' in value && Array.isArray(value.channels)
    && value.channels.every((id) => typeof id === 'string')
    && (!('autoVoice' in value) || (
      typeof value.autoVoice === 'object' && value.autoVoice !== null
      && Object.values(value.autoVoice).every((id) => typeof id === 'string')
    ))
}

/** Which channels are translated automatically. None are until someone turns one on. */
export class TranslationSettings {
  #saving: Promise<void> = Promise.resolve()

  private constructor(
    private readonly filePath: string,
    readonly channels: Set<string>,
    private readonly autoVoice: Map<string, string>,
  ) {}

  static async open(filePath: string): Promise<TranslationSettings> {
    let source: string
    try {
      source = await readFile(filePath, 'utf8')
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
      return new TranslationSettings(filePath, new Set(), new Map())
    }
    const value: unknown = JSON.parse(source)
    if (!isSettingsFile(value)) throw new Error(`${filePath} is not a translation settings file.`)
    return new TranslationSettings(
      filePath, new Set(value.channels), new Map(Object.entries(value.autoVoice ?? {})),
    )
  }

  isOn(channelId: string): boolean {
    return this.channels.has(channelId)
  }

  set(channelId: string, on: boolean): Promise<void> {
    if (on) this.channels.add(channelId)
    else this.channels.delete(channelId)
    return this.#save()
  }

  /** The voice channel the bot joins on its own. One per server, since it can't be in two. */
  autoVoiceChannel(guildId: string): string | null {
    return this.autoVoice.get(guildId) ?? null
  }

  setAutoVoiceChannel(guildId: string, channelId: string | null): Promise<void> {
    if (channelId) this.autoVoice.set(guildId, channelId)
    else this.autoVoice.delete(guildId)
    return this.#save()
  }

  #save(): Promise<void> {
    const save = async (): Promise<void> => {
      const contents: SettingsFile = {
        version: 1, channels: [...this.channels], autoVoice: Object.fromEntries(this.autoVoice),
      }
      await mkdir(dirname(this.filePath), { recursive: true })
      const temporaryPath = `${this.filePath}.tmp`
      await writeFile(temporaryPath, `${JSON.stringify(contents, null, 2)}\n`, 'utf8')
      await rename(temporaryPath, this.filePath)
    }
    this.#saving = this.#saving.then(save, save)
    return this.#saving
  }
}
