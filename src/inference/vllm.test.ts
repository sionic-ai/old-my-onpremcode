import { describe, test, expect, mock, beforeEach, afterEach } from "bun:test"
import { VllmClient } from "./vllm"
import type { VllmConfig } from "../config/schema"

describe("VllmClient", () => {
  const originalFetch = globalThis.fetch

  afterEach(() => {
    globalThis.fetch = originalFetch
  })

  describe("constructor", () => {
    test("initializes with manual endpoints", () => {
      // #given
      const config: VllmConfig = {
        endpoints: [
          { url: "http://vllm-1:8000/v1", model: "llama-3-70b" },
          { url: "http://vllm-2:8000/v1", model: "llama-3-8b" },
        ],
      }

      // #when
      const client = new VllmClient(config)

      // #then
      expect(client.getEndpoints()).toHaveLength(2)
      expect(client.getEndpoints()[0].url).toBe("http://vllm-1:8000/v1")
    })

    test("builds K8s endpoint when auto_discover is enabled", () => {
      // #given
      const config: VllmConfig = {
        auto_discover: true,
        k8s_namespace: "ml-inference",
        k8s_service_name: "vllm-service",
        k8s_port: 8000,
        endpoints: [],
      }

      // #when
      const client = new VllmClient(config)

      // #then
      const endpoints = client.getEndpoints()
      expect(endpoints).toHaveLength(1)
      expect(endpoints[0].url).toBe("http://vllm-service.ml-inference.svc.cluster.local:8000/v1")
      expect(endpoints[0].model).toBe("auto")
    })

    test("K8s endpoint is prepended before manual endpoints", () => {
      // #given
      const config: VllmConfig = {
        auto_discover: true,
        k8s_namespace: "default",
        k8s_service_name: "vllm",
        endpoints: [{ url: "http://manual:8000/v1", model: "llama" }],
      }

      // #when
      const client = new VllmClient(config)

      // #then
      const endpoints = client.getEndpoints()
      expect(endpoints).toHaveLength(2)
      expect(endpoints[0].url).toContain("vllm.default.svc.cluster.local")
      expect(endpoints[1].url).toBe("http://manual:8000/v1")
    })
  })

  describe("isAvailable", () => {
    test("returns true when /models endpoint responds OK", async () => {
      // #given
      const config: VllmConfig = {
        endpoints: [{ url: "http://vllm:8000/v1", model: "llama" }],
      }
      const client = new VllmClient(config)

      globalThis.fetch = mock(() =>
        Promise.resolve(new Response(JSON.stringify({ data: [] }), { status: 200 }))
      ) as unknown as typeof fetch

      // #when
      const result = await client.isAvailable()

      // #then
      expect(result).toBe(true)
    })

    test("returns false when no endpoints configured", async () => {
      // #given
      const config: VllmConfig = { endpoints: [] }
      const client = new VllmClient(config)

      // #when
      const result = await client.isAvailable()

      // #then
      expect(result).toBe(false)
    })

    test("returns false when fetch fails", async () => {
      // #given
      const config: VllmConfig = {
        endpoints: [{ url: "http://vllm:8000/v1", model: "llama" }],
      }
      const client = new VllmClient(config)

      globalThis.fetch = mock(() => Promise.reject(new Error("Connection refused"))) as unknown as typeof fetch

      // #when
      const result = await client.isAvailable()

      // #then
      expect(result).toBe(false)
    })
  })

  describe("chat", () => {
    test("sends request with correct format", async () => {
      // #given
      const config: VllmConfig = {
        endpoints: [{ url: "http://vllm:8000/v1", model: "llama-3-70b" }],
      }
      const client = new VllmClient(config)

      const mockResponse = {
        id: "chat-123",
        object: "chat.completion",
        created: 1234567890,
        model: "llama-3-70b",
        choices: [{
          index: 0,
          message: { role: "assistant", content: "Hello!" },
          finish_reason: "stop",
        }],
      }

      let capturedBody: unknown
      globalThis.fetch = mock((url: string, options: RequestInit) => {
        capturedBody = JSON.parse(options.body as string)
        return Promise.resolve(new Response(JSON.stringify(mockResponse), { status: 200 }))
      }) as unknown as typeof fetch

      // #when
      const result = await client.chat({
        model: "any-model",
        messages: [{ role: "user", content: "Hi" }],
        temperature: 0.5,
        max_tokens: 1000,
      })

      // #then
      expect(result.choices[0].message.content).toBe("Hello!")
      expect((capturedBody as Record<string, unknown>).model).toBe("llama-3-70b")
      expect((capturedBody as Record<string, unknown>).temperature).toBe(0.5)
    })

    test("uses request model when endpoint model is 'auto'", async () => {
      // #given
      const config: VllmConfig = {
        endpoints: [{ url: "http://vllm:8000/v1", model: "auto" }],
      }
      const client = new VllmClient(config)

      let capturedModel: string | undefined
      globalThis.fetch = mock((url: string, options: RequestInit) => {
        const body = JSON.parse(options.body as string)
        capturedModel = body.model
        return Promise.resolve(new Response(JSON.stringify({
          id: "1",
          object: "chat.completion",
          created: 1,
          model: "requested-model",
          choices: [{ index: 0, message: { role: "assistant", content: "ok" }, finish_reason: "stop" }],
        }), { status: 200 }))
      }) as unknown as typeof fetch

      // #when
      await client.chat({
        model: "requested-model",
        messages: [{ role: "user", content: "test" }],
      })

      // #then
      expect(capturedModel).toBe("requested-model")
    })

    test("throws error when no endpoint configured", async () => {
      // #given
      const config: VllmConfig = { endpoints: [] }
      const client = new VllmClient(config)

      // #when/#then
      await expect(
        client.chat({ model: "test", messages: [{ role: "user", content: "hi" }] })
      ).rejects.toThrow("No vLLM endpoint configured")
    })

    test("tries all endpoints on failure (failover)", async () => {
      // #given
      const config: VllmConfig = {
        endpoints: [
          { url: "http://vllm-1:8000/v1", model: "llama" },
          { url: "http://vllm-2:8000/v1", model: "llama" },
        ],
      }
      const client = new VllmClient(config)

      const calledUrls: string[] = []
      globalThis.fetch = mock((url: string) => {
        calledUrls.push(url)
        return Promise.resolve(new Response("Server Error", { status: 500 }))
      }) as unknown as typeof fetch

      // #when
      try {
        await client.chat({ model: "test", messages: [] })
      } catch {
      }

      // #then
      expect(calledUrls).toHaveLength(2)
      expect(calledUrls.some(u => u.includes("vllm-1"))).toBe(true)
      expect(calledUrls.some(u => u.includes("vllm-2"))).toBe(true)
    })

    test("succeeds when at least one endpoint works", async () => {
      // #given
      const config: VllmConfig = {
        endpoints: [
          { url: "http://vllm-1:8000/v1", model: "llama" },
          { url: "http://vllm-2:8000/v1", model: "llama" },
        ],
      }
      const client = new VllmClient(config)

      const failedUrls: string[] = []
      globalThis.fetch = mock((url: string) => {
        if (url.includes("vllm-1")) {
          failedUrls.push(url)
          return Promise.resolve(new Response("Server Error", { status: 500 }))
        }
        return Promise.resolve(new Response(JSON.stringify({
          id: "1",
          object: "chat.completion",
          created: 1,
          model: "llama",
          choices: [{ index: 0, message: { role: "assistant", content: "success" }, finish_reason: "stop" }],
        }), { status: 200 }))
      }) as unknown as typeof fetch

      // #when
      const result = await client.chat({ model: "test", messages: [{ role: "user", content: "hi" }] })

      // #then
      expect(result.choices[0].message.content).toBe("success")
    })

    test("includes api_key in Authorization header when configured", async () => {
      // #given
      const config: VllmConfig = {
        endpoints: [{ url: "http://vllm:8000/v1", model: "llama", api_key: "secret-key" }],
      }
      const client = new VllmClient(config)

      let capturedHeaders: Record<string, string> | undefined
      globalThis.fetch = mock((url: string, options: RequestInit) => {
        capturedHeaders = options.headers as Record<string, string>
        return Promise.resolve(new Response(JSON.stringify({
          id: "1",
          object: "chat.completion",
          created: 1,
          model: "llama",
          choices: [{ index: 0, message: { role: "assistant", content: "ok" }, finish_reason: "stop" }],
        }), { status: 200 }))
      }) as unknown as typeof fetch

      // #when
      await client.chat({ model: "test", messages: [{ role: "user", content: "hi" }] })

      // #then
      expect(capturedHeaders?.["Authorization"]).toBe("Bearer secret-key")
    })
  })

  describe("listModels", () => {
    test("returns model IDs from /models endpoint", async () => {
      // #given
      const config: VllmConfig = {
        endpoints: [{ url: "http://vllm:8000/v1", model: "llama" }],
      }
      const client = new VllmClient(config)

      globalThis.fetch = mock(() =>
        Promise.resolve(new Response(JSON.stringify({
          data: [
            { id: "meta-llama/Llama-3.1-70B" },
            { id: "meta-llama/Llama-3.1-8B" },
          ],
        }), { status: 200 }))
      ) as unknown as typeof fetch

      // #when
      const models = await client.listModels()

      // #then
      expect(models).toEqual(["meta-llama/Llama-3.1-70B", "meta-llama/Llama-3.1-8B"])
    })

    test("returns empty array when no endpoints", async () => {
      // #given
      const config: VllmConfig = { endpoints: [] }
      const client = new VllmClient(config)

      // #when
      const models = await client.listModels()

      // #then
      expect(models).toEqual([])
    })
  })

  describe("addEndpoint", () => {
    test("adds endpoint to list", () => {
      // #given
      const config: VllmConfig = {
        endpoints: [{ url: "http://vllm-1:8000/v1", model: "llama" }],
      }
      const client = new VllmClient(config)

      // #when
      client.addEndpoint({ url: "http://vllm-2:8000/v1", model: "qwen" })

      // #then
      expect(client.getEndpoints()).toHaveLength(2)
      expect(client.getEndpoints()[1].url).toBe("http://vllm-2:8000/v1")
    })
  })

  describe("health tracking", () => {
    test("getEndpointHealth returns health status for all endpoints", () => {
      // #given
      const config: VllmConfig = {
        endpoints: [
          { url: "http://vllm-1:8000/v1", model: "llama" },
          { url: "http://vllm-2:8000/v1", model: "llama" },
        ],
      }
      const client = new VllmClient(config)

      // #when
      const health = client.getEndpointHealth()

      // #then
      expect(health).toHaveLength(2)
      expect(health[0].healthy).toBe(true)
      expect(health[1].healthy).toBe(true)
    })

    test("getHealthyEndpointCount returns count of healthy endpoints", () => {
      // #given
      const config: VllmConfig = {
        endpoints: [
          { url: "http://vllm-1:8000/v1", model: "llama" },
          { url: "http://vllm-2:8000/v1", model: "llama" },
        ],
      }
      const client = new VllmClient(config)

      // #when
      const count = client.getHealthyEndpointCount()

      // #then
      expect(count).toBe(2)
    })

    test("checkAllEndpoints checks all endpoints in parallel", async () => {
      // #given
      const config: VllmConfig = {
        endpoints: [
          { url: "http://vllm-1:8000/v1", model: "llama" },
          { url: "http://vllm-2:8000/v1", model: "llama" },
        ],
      }
      const client = new VllmClient(config)

      globalThis.fetch = mock((url: string) => {
        if (url.includes("vllm-1")) {
          return Promise.resolve(new Response(JSON.stringify({ data: [] }), { status: 200 }))
        }
        return Promise.resolve(new Response("Error", { status: 500 }))
      }) as unknown as typeof fetch

      // #when
      const results = await client.checkAllEndpoints()

      // #then
      expect(results.get("http://vllm-1:8000/v1")).toBe(true)
      expect(results.get("http://vllm-2:8000/v1")).toBe(false)
    })
  })
})
