import { describe, test, expect, mock, afterEach } from "bun:test"
import { OllamaClient } from "./ollama"
import type { OllamaConfig } from "../config/schema"

describe("OllamaClient", () => {
  const originalFetch = globalThis.fetch

  afterEach(() => {
    globalThis.fetch = originalFetch
  })

  describe("constructor", () => {
    test("uses default host and port", () => {
      // #given
      const config: OllamaConfig = {}

      // #when
      const client = new OllamaClient(config)

      // #then
      expect(client.name).toBe("ollama")
    })

    test("uses custom host and port", () => {
      // #given
      const config: OllamaConfig = {
        host: "ollama-server",
        port: 12345,
      }

      // #when
      const client = new OllamaClient(config)

      // #then
      expect(client.name).toBe("ollama")
    })
  })

  describe("isAvailable", () => {
    test("returns true when /api/tags responds OK", async () => {
      // #given
      const config: OllamaConfig = {}
      const client = new OllamaClient(config)

      globalThis.fetch = mock(() =>
        Promise.resolve(new Response(JSON.stringify({ models: [] }), { status: 200 }))
      ) as unknown as typeof fetch

      // #when
      const result = await client.isAvailable()

      // #then
      expect(result).toBe(true)
    })

    test("returns false when fetch fails", async () => {
      // #given
      const config: OllamaConfig = {}
      const client = new OllamaClient(config)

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
      const config: OllamaConfig = {}
      const client = new OllamaClient(config)

      const ollamaResponse = {
        model: "llama3.1:70b",
        created_at: "2024-01-01T00:00:00Z",
        message: { role: "assistant", content: "Hello from Ollama!" },
        done: true,
        prompt_eval_count: 10,
        eval_count: 20,
      }

      let capturedBody: unknown
      globalThis.fetch = mock((url: string, options: RequestInit) => {
        capturedBody = JSON.parse(options.body as string)
        return Promise.resolve(new Response(JSON.stringify(ollamaResponse), { status: 200 }))
      }) as unknown as typeof fetch

      // #when
      const result = await client.chat({
        model: "llama3.1:70b",
        messages: [{ role: "user", content: "Hi" }],
        temperature: 0.8,
        max_tokens: 2000,
      })

      // #then
      expect(result.choices[0].message.content).toBe("Hello from Ollama!")
      expect(result.model).toBe("llama3.1:70b")
      expect((capturedBody as Record<string, unknown>).model).toBe("llama3.1:70b")
      expect((capturedBody as Record<string, unknown>).stream).toBe(false)
      expect(((capturedBody as Record<string, unknown>).options as Record<string, unknown>).temperature).toBe(0.8)
      expect(((capturedBody as Record<string, unknown>).options as Record<string, unknown>).num_predict).toBe(2000)
    })

    test("converts Ollama response to OpenAI format", async () => {
      // #given
      const config: OllamaConfig = {}
      const client = new OllamaClient(config)

      const ollamaResponse = {
        model: "codellama:34b",
        created_at: "2024-01-01T00:00:00Z",
        message: { role: "assistant", content: "Code response" },
        done: true,
        prompt_eval_count: 50,
        eval_count: 100,
      }

      globalThis.fetch = mock(() =>
        Promise.resolve(new Response(JSON.stringify(ollamaResponse), { status: 200 }))
      ) as unknown as typeof fetch

      // #when
      const result = await client.chat({
        model: "codellama:34b",
        messages: [{ role: "user", content: "Write code" }],
      })

      // #then
      expect(result.object).toBe("chat.completion")
      expect(result.choices).toHaveLength(1)
      expect(result.choices[0].index).toBe(0)
      expect(result.choices[0].finish_reason).toBe("stop")
      expect(result.usage?.prompt_tokens).toBe(50)
      expect(result.usage?.completion_tokens).toBe(100)
      expect(result.usage?.total_tokens).toBe(150)
    })

    test("throws error on API failure", async () => {
      // #given
      const config: OllamaConfig = {}
      const client = new OllamaClient(config)

      globalThis.fetch = mock(() =>
        Promise.resolve(new Response("Model not found", { status: 404 }))
      ) as unknown as typeof fetch

      // #when/#then
      await expect(
        client.chat({ model: "nonexistent", messages: [{ role: "user", content: "hi" }] })
      ).rejects.toThrow("Ollama API error (404)")
    })
  })

  describe("listModels", () => {
    test("returns model names from /api/tags", async () => {
      // #given
      const config: OllamaConfig = {}
      const client = new OllamaClient(config)

      globalThis.fetch = mock(() =>
        Promise.resolve(new Response(JSON.stringify({
          models: [
            { name: "llama3.1:70b" },
            { name: "codellama:34b" },
            { name: "qwen2.5:72b" },
          ],
        }), { status: 200 }))
      ) as unknown as typeof fetch

      // #when
      const models = await client.listModels()

      // #then
      expect(models).toEqual(["llama3.1:70b", "codellama:34b", "qwen2.5:72b"])
    })

    test("returns configured models on API failure", async () => {
      // #given
      const config: OllamaConfig = {
        models: ["fallback-model"],
      }
      const client = new OllamaClient(config)

      globalThis.fetch = mock(() => Promise.reject(new Error("Connection failed"))) as unknown as typeof fetch

      // #when
      const models = await client.listModels()

      // #then
      expect(models).toEqual(["fallback-model"])
    })
  })

  describe("pullModel", () => {
    test("returns true on successful pull", async () => {
      // #given
      const config: OllamaConfig = {}
      const client = new OllamaClient(config)

      let capturedBody: unknown
      globalThis.fetch = mock((url: string, options: RequestInit) => {
        capturedBody = JSON.parse(options.body as string)
        return Promise.resolve(new Response("{}", { status: 200 }))
      }) as unknown as typeof fetch

      // #when
      const result = await client.pullModel("llama3.1:8b")

      // #then
      expect(result).toBe(true)
      expect((capturedBody as Record<string, unknown>).name).toBe("llama3.1:8b")
      expect((capturedBody as Record<string, unknown>).stream).toBe(false)
    })

    test("returns false on pull failure", async () => {
      // #given
      const config: OllamaConfig = {}
      const client = new OllamaClient(config)

      globalThis.fetch = mock(() => Promise.reject(new Error("Download failed"))) as unknown as typeof fetch

      // #when
      const result = await client.pullModel("nonexistent-model")

      // #then
      expect(result).toBe(false)
    })
  })
})
