import type {
  InferenceProvider,
  ChatCompletionRequest,
  ChatCompletionResponse,
} from "./types"
import type { VllmConfig, VllmEndpoint } from "../config/schema"

export class VllmClient implements InferenceProvider {
  name = "vllm"
  private endpoints: VllmEndpoint[]
  private currentEndpointIndex = 0

  constructor(config: VllmConfig) {
    this.endpoints = config.endpoints ?? []
    
    if (config.auto_discover && config.k8s_service_name) {
      const k8sEndpoint = this.buildK8sEndpoint(config)
      if (k8sEndpoint) {
        this.endpoints.unshift(k8sEndpoint)
      }
    }
  }

  private buildK8sEndpoint(config: VllmConfig): VllmEndpoint | null {
    const namespace = config.k8s_namespace ?? "default"
    const serviceName = config.k8s_service_name
    const port = config.k8s_port ?? 8000
    
    if (!serviceName) return null
    
    const url = `http://${serviceName}.${namespace}.svc.cluster.local:${port}/v1`
    
    return {
      url,
      model: "auto",
    }
  }

  private getEndpoint(): VllmEndpoint | null {
    if (this.endpoints.length === 0) return null
    return this.endpoints[this.currentEndpointIndex % this.endpoints.length]
  }

  private rotateEndpoint(): void {
    this.currentEndpointIndex = (this.currentEndpointIndex + 1) % this.endpoints.length
  }

  async isAvailable(): Promise<boolean> {
    const endpoint = this.getEndpoint()
    if (!endpoint) return false
    
    try {
      const response = await fetch(`${endpoint.url}/models`, {
        method: "GET",
        headers: this.buildHeaders(endpoint),
        signal: AbortSignal.timeout(5000),
      })
      return response.ok
    } catch {
      return false
    }
  }

  private buildHeaders(endpoint: VllmEndpoint): Record<string, string> {
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
    }
    
    if (endpoint.api_key) {
      headers["Authorization"] = `Bearer ${endpoint.api_key}`
    }
    
    return headers
  }

  async chat(request: ChatCompletionRequest): Promise<ChatCompletionResponse> {
    const endpoint = this.getEndpoint()
    if (!endpoint) {
      throw new Error("No vLLM endpoint configured")
    }

    const model = endpoint.model === "auto" ? request.model : endpoint.model

    const body = {
      model,
      messages: request.messages,
      temperature: request.temperature ?? endpoint.temperature ?? 0.7,
      max_tokens: request.max_tokens ?? endpoint.max_tokens ?? 4096,
      top_p: request.top_p ?? 1.0,
      stream: false,
    }

    try {
      const response = await fetch(`${endpoint.url}/chat/completions`, {
        method: "POST",
        headers: this.buildHeaders(endpoint),
        body: JSON.stringify(body),
      })

      if (!response.ok) {
        const errorText = await response.text()
        this.rotateEndpoint()
        throw new Error(`vLLM API error (${response.status}): ${errorText}`)
      }

      return await response.json() as ChatCompletionResponse
    } catch (error) {
      this.rotateEndpoint()
      throw error
    }
  }

  async listModels(): Promise<string[]> {
    const endpoint = this.getEndpoint()
    if (!endpoint) return []

    try {
      const response = await fetch(`${endpoint.url}/models`, {
        method: "GET",
        headers: this.buildHeaders(endpoint),
      })

      if (!response.ok) return []

      const data = await response.json() as { data: Array<{ id: string }> }
      return data.data.map((m) => m.id)
    } catch {
      return []
    }
  }

  addEndpoint(endpoint: VllmEndpoint): void {
    this.endpoints.push(endpoint)
  }

  getEndpoints(): VllmEndpoint[] {
    return [...this.endpoints]
  }
}

export function createVllmClient(config: VllmConfig): VllmClient {
  return new VllmClient(config)
}
