export * from "./types"
export * from "./vllm"
export * from "./ollama"

import type { InferenceProvider, ChatCompletionRequest, ChatCompletionResponse } from "./types"
import type { OnPremConfig } from "../config/schema"
import { VllmClient } from "./vllm"
import { OllamaClient } from "./ollama"

export class InferenceManager {
  private vllmClient: VllmClient | null = null
  private ollamaClient: OllamaClient | null = null
  private modelMapping: Map<string, string> = new Map()
  private mode: "cloud" | "onprem"

  constructor(config?: OnPremConfig) {
    this.mode = config?.mode ?? "cloud"
    
    if (config?.vllm) {
      this.vllmClient = new VllmClient(config.vllm)
    }
    
    if (config?.ollama?.enabled) {
      this.ollamaClient = new OllamaClient(config.ollama)
    }
    
    if (config?.model_mapping) {
      for (const [cloud, local] of Object.entries(config.model_mapping)) {
        this.modelMapping.set(cloud, local)
      }
    }
  }

  isOnPremMode(): boolean {
    return this.mode === "onprem"
  }

  resolveModel(cloudModel: string): string {
    if (this.mode === "cloud") {
      return cloudModel
    }
    return this.modelMapping.get(cloudModel) ?? cloudModel
  }

  async getAvailableProvider(): Promise<InferenceProvider | null> {
    if (this.mode === "cloud") {
      return null
    }

    if (this.vllmClient && await this.vllmClient.isAvailable()) {
      return this.vllmClient
    }

    if (this.ollamaClient && await this.ollamaClient.isAvailable()) {
      return this.ollamaClient
    }

    return null
  }

  async chat(request: ChatCompletionRequest): Promise<ChatCompletionResponse | null> {
    const provider = await this.getAvailableProvider()
    if (!provider) {
      return null
    }

    const resolvedRequest = {
      ...request,
      model: this.resolveModel(request.model),
    }

    return provider.chat(resolvedRequest)
  }

  async listAvailableModels(): Promise<{ vllm: string[]; ollama: string[] }> {
    const result = { vllm: [] as string[], ollama: [] as string[] }

    if (this.vllmClient && await this.vllmClient.isAvailable()) {
      result.vllm = await this.vllmClient.listModels()
    }

    if (this.ollamaClient && await this.ollamaClient.isAvailable()) {
      result.ollama = await this.ollamaClient.listModels()
    }

    return result
  }

  getVllmClient(): VllmClient | null {
    return this.vllmClient
  }

  getOllamaClient(): OllamaClient | null {
    return this.ollamaClient
  }
}

let inferenceManager: InferenceManager | null = null

export function initInferenceManager(config?: OnPremConfig): InferenceManager {
  inferenceManager = new InferenceManager(config)
  return inferenceManager
}

export function getInferenceManager(): InferenceManager | null {
  return inferenceManager
}
