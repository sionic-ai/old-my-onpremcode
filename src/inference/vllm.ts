import type {
  InferenceProvider,
  ChatCompletionRequest,
  ChatCompletionResponse,
} from "./types"
import type { VllmConfig, VllmEndpoint } from "../config/schema"

interface EndpointHealth {
  url: string
  healthy: boolean
  lastCheck: number
  consecutiveFailures: number
  lastError?: string
}

const HEALTH_CHECK_INTERVAL_MS = 30_000
const MAX_CONSECUTIVE_FAILURES = 3
const UNHEALTHY_COOLDOWN_MS = 60_000

export class VllmClient implements InferenceProvider {
  name = "vllm"
  private endpoints: VllmEndpoint[]
  private healthStatus: Map<string, EndpointHealth> = new Map()
  private currentIndex = 0
  private loadBalanceMode: "round-robin" | "failover"

  constructor(config: VllmConfig) {
    this.endpoints = config.endpoints ?? []
    this.loadBalanceMode = this.endpoints.length > 1 ? "round-robin" : "failover"
    
    if (config.auto_discover && config.k8s_service_name) {
      const k8sEndpoint = this.buildK8sEndpoint(config)
      if (k8sEndpoint) {
        this.endpoints.unshift(k8sEndpoint)
      }
    }

    for (const endpoint of this.endpoints) {
      this.healthStatus.set(endpoint.url, {
        url: endpoint.url,
        healthy: true,
        lastCheck: 0,
        consecutiveFailures: 0,
      })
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

  private getHealthyEndpoints(): VllmEndpoint[] {
    const now = Date.now()
    return this.endpoints.filter((endpoint) => {
      const health = this.healthStatus.get(endpoint.url)
      if (!health) return true
      
      if (health.healthy) return true
      
      if (now - health.lastCheck > UNHEALTHY_COOLDOWN_MS) {
        health.healthy = true
        health.consecutiveFailures = 0
        return true
      }
      
      return false
    })
  }

  private selectEndpoint(): VllmEndpoint | null {
    if (this.endpoints.length === 0) return null

    const healthyEndpoints = this.getHealthyEndpoints()
    
    if (healthyEndpoints.length > 0) {
      if (this.loadBalanceMode === "round-robin") {
        this.currentIndex = (this.currentIndex + 1) % healthyEndpoints.length
        return healthyEndpoints[this.currentIndex]
      }
      return healthyEndpoints[0]
    }

    this.currentIndex = (this.currentIndex + 1) % this.endpoints.length
    return this.endpoints[this.currentIndex]
  }

  private markEndpointHealthy(url: string): void {
    const health = this.healthStatus.get(url)
    if (health) {
      health.healthy = true
      health.consecutiveFailures = 0
      health.lastCheck = Date.now()
      health.lastError = undefined
    }
  }

  private markEndpointUnhealthy(url: string, error: string): void {
    const health = this.healthStatus.get(url)
    if (health) {
      health.consecutiveFailures++
      health.lastCheck = Date.now()
      health.lastError = error
      
      if (health.consecutiveFailures >= MAX_CONSECUTIVE_FAILURES) {
        health.healthy = false
      }
    }
  }

  async isAvailable(): Promise<boolean> {
    const endpoint = this.selectEndpoint()
    if (!endpoint) return false
    
    try {
      const response = await fetch(`${endpoint.url}/models`, {
        method: "GET",
        headers: this.buildHeaders(endpoint),
        signal: AbortSignal.timeout(5000),
      })
      
      if (response.ok) {
        this.markEndpointHealthy(endpoint.url)
        return true
      }
      
      this.markEndpointUnhealthy(endpoint.url, `HTTP ${response.status}`)
      return false
    } catch (error) {
      this.markEndpointUnhealthy(endpoint.url, error instanceof Error ? error.message : "Unknown error")
      return false
    }
  }

  async checkAllEndpoints(): Promise<Map<string, boolean>> {
    const results = new Map<string, boolean>()
    
    const checks = this.endpoints.map(async (endpoint) => {
      try {
        const response = await fetch(`${endpoint.url}/models`, {
          method: "GET",
          headers: this.buildHeaders(endpoint),
          signal: AbortSignal.timeout(5000),
        })
        
        if (response.ok) {
          this.markEndpointHealthy(endpoint.url)
          results.set(endpoint.url, true)
        } else {
          this.markEndpointUnhealthy(endpoint.url, `HTTP ${response.status}`)
          results.set(endpoint.url, false)
        }
      } catch (error) {
        this.markEndpointUnhealthy(endpoint.url, error instanceof Error ? error.message : "Unknown error")
        results.set(endpoint.url, false)
      }
    })
    
    await Promise.all(checks)
    return results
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
    const triedEndpoints = new Set<string>()
    let lastError: Error | null = null

    while (triedEndpoints.size < this.endpoints.length) {
      const endpoint = this.selectEndpoint()
      if (!endpoint) {
        throw new Error("No vLLM endpoint configured")
      }

      if (triedEndpoints.has(endpoint.url)) {
        const untried = this.endpoints.find(e => !triedEndpoints.has(e.url))
        if (!untried) break
        triedEndpoints.add(untried.url)
        continue
      }

      triedEndpoints.add(endpoint.url)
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
          this.markEndpointUnhealthy(endpoint.url, `HTTP ${response.status}: ${errorText}`)
          lastError = new Error(`vLLM API error (${response.status}): ${errorText}`)
          continue
        }

        this.markEndpointHealthy(endpoint.url)
        return await response.json() as ChatCompletionResponse
      } catch (error) {
        this.markEndpointUnhealthy(endpoint.url, error instanceof Error ? error.message : "Unknown error")
        lastError = error instanceof Error ? error : new Error(String(error))
        continue
      }
    }

    if (lastError) {
      throw lastError
    }
    throw new Error("No vLLM endpoint configured")
  }

  async listModels(): Promise<string[]> {
    const endpoint = this.selectEndpoint()
    if (!endpoint) return []

    try {
      const response = await fetch(`${endpoint.url}/models`, {
        method: "GET",
        headers: this.buildHeaders(endpoint),
      })

      if (!response.ok) {
        this.markEndpointUnhealthy(endpoint.url, `HTTP ${response.status}`)
        return []
      }

      this.markEndpointHealthy(endpoint.url)
      const data = await response.json() as { data: Array<{ id: string }> }
      return data.data.map((m) => m.id)
    } catch (error) {
      this.markEndpointUnhealthy(endpoint.url, error instanceof Error ? error.message : "Unknown error")
      return []
    }
  }

  addEndpoint(endpoint: VllmEndpoint): void {
    this.endpoints.push(endpoint)
    this.healthStatus.set(endpoint.url, {
      url: endpoint.url,
      healthy: true,
      lastCheck: 0,
      consecutiveFailures: 0,
    })
    
    if (this.endpoints.length > 1) {
      this.loadBalanceMode = "round-robin"
    }
  }

  getEndpoints(): VllmEndpoint[] {
    return [...this.endpoints]
  }

  getEndpointHealth(): EndpointHealth[] {
    return Array.from(this.healthStatus.values())
  }

  getHealthyEndpointCount(): number {
    return this.getHealthyEndpoints().length
  }
}

export function createVllmClient(config: VllmConfig): VllmClient {
  return new VllmClient(config)
}
