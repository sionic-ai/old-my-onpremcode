import type {
  InferenceProvider,
  ChatCompletionRequest,
  ChatCompletionResponse,
  ChatMessage,
} from "./types"
import type { OllamaConfig } from "../config/schema"

interface OllamaGenerateResponse {
  model: string
  created_at: string
  message: {
    role: string
    content: string
  }
  done: boolean
  total_duration?: number
  load_duration?: number
  prompt_eval_count?: number
  eval_count?: number
}

export class OllamaClient implements InferenceProvider {
  name = "ollama"
  private host: string
  private port: number
  private models: string[]

  constructor(config: OllamaConfig) {
    this.host = config.host ?? "localhost"
    this.port = config.port ?? 11434
    this.models = config.models ?? []
  }

  private get baseUrl(): string {
    return `http://${this.host}:${this.port}`
  }

  async isAvailable(): Promise<boolean> {
    try {
      const response = await fetch(`${this.baseUrl}/api/tags`, {
        method: "GET",
        signal: AbortSignal.timeout(5000),
      })
      return response.ok
    } catch {
      return false
    }
  }

  async chat(request: ChatCompletionRequest): Promise<ChatCompletionResponse> {
    const body = {
      model: request.model,
      messages: request.messages.map((m) => ({
        role: m.role,
        content: m.content,
      })),
      stream: false,
      options: {
        temperature: request.temperature ?? 0.7,
        num_predict: request.max_tokens ?? 4096,
        top_p: request.top_p ?? 1.0,
      },
    }

    const response = await fetch(`${this.baseUrl}/api/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    })

    if (!response.ok) {
      const errorText = await response.text()
      throw new Error(`Ollama API error (${response.status}): ${errorText}`)
    }

    const data = await response.json() as OllamaGenerateResponse

    const chatResponse: ChatCompletionResponse = {
      id: `ollama-${Date.now()}`,
      object: "chat.completion",
      created: Math.floor(Date.now() / 1000),
      model: data.model,
      choices: [
        {
          index: 0,
          message: {
            role: "assistant",
            content: data.message.content,
          },
          finish_reason: data.done ? "stop" : null,
        },
      ],
      usage: data.prompt_eval_count && data.eval_count
        ? {
            prompt_tokens: data.prompt_eval_count,
            completion_tokens: data.eval_count,
            total_tokens: data.prompt_eval_count + data.eval_count,
          }
        : undefined,
    }

    return chatResponse
  }

  async listModels(): Promise<string[]> {
    try {
      const response = await fetch(`${this.baseUrl}/api/tags`, {
        method: "GET",
      })

      if (!response.ok) return this.models

      const data = await response.json() as { models: Array<{ name: string }> }
      return data.models.map((m) => m.name)
    } catch {
      return this.models
    }
  }

  async pullModel(modelName: string): Promise<boolean> {
    try {
      const response = await fetch(`${this.baseUrl}/api/pull`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: modelName, stream: false }),
      })
      return response.ok
    } catch {
      return false
    }
  }
}

export function createOllamaClient(config: OllamaConfig): OllamaClient {
  return new OllamaClient(config)
}
