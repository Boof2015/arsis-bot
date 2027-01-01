export interface ChatRequest {
  system: string
  user: string
  maxTokens: number
  /** Restricts the answer to these exact strings. */
  choices?: readonly string[]
  /** Each kind of prompt keeps its own slot, so its cached beginning is reused. */
  slot: number
}

export interface ChatModel {
  complete(request: ChatRequest): Promise<string>
}

interface ChatCompletion {
  choices?: Array<{ finish_reason?: string; message?: { content?: string | null } }>
}

const REQUEST_TIMEOUT_MILLISECONDS = 120_000

/** Gemma 4 E2B, served by llama.cpp's llama-server. */
export class LlamaServer implements ChatModel {
  constructor(private readonly baseUrl: string) {}

  async complete(request: ChatRequest): Promise<string> {
    const response = await fetch(new URL('/v1/chat/completions', this.baseUrl), {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MILLISECONDS),
      body: JSON.stringify({
        messages: [
          { role: 'system', content: request.system },
          { role: 'user', content: request.user },
        ],
        temperature: 0,
        max_tokens: request.maxTokens,
        cache_prompt: true,
        id_slot: request.slot,
        chat_template_kwargs: { enable_thinking: false },
        ...(request.choices
          ? { grammar: `root ::= ${request.choices.map((choice) => JSON.stringify(choice)).join(' | ')}` }
          : {}),
      }),
    })
    if (!response.ok) throw new Error(`The translation model answered with HTTP ${response.status}.`)
    const choice = (await response.json() as ChatCompletion).choices?.[0]
    const content = choice?.message?.content?.trim()
    if (!content) throw new Error('The translation model returned no text.')
    if (choice?.finish_reason === 'length' && !request.choices) {
      throw new Error('The translation ran past its length limit.')
    }
    return content
  }
}
