export interface ChatMessage {
  role: "system" | "user" | "assistant"
  content: string
}

export interface ChatCompletionRequest {
  model: string
  messages: ChatMessage[]
  temperature?: number
  max_tokens?: number
  top_p?: number
  stream?: boolean
}

export interface ChatCompletionChoice {
  index: number
  message: ChatMessage
  finish_reason: "stop" | "length" | "tool_calls" | null
}

export interface ChatCompletionResponse {
  id: string
  object: "chat.completion"
  created: number
  model: string
  choices: ChatCompletionChoice[]
  usage?: {
    prompt_tokens: number
    completion_tokens: number
    total_tokens: number
  }
}

export interface InferenceProvider {
  name: string
  isAvailable(): Promise<boolean>
  chat(request: ChatCompletionRequest): Promise<ChatCompletionResponse>
  listModels(): Promise<string[]>
}

export interface InferenceConfig {
  provider: "vllm" | "ollama"
  endpoint: string
  model: string
  apiKey?: string
}
