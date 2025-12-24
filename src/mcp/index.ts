import { websearch_exa } from "./websearch-exa"
import { context7 } from "./context7"
import { grep_app } from "./grep-app"
import type { McpName } from "./types"

export { McpNameSchema, type McpName } from "./types"

const allBuiltinMcps: Record<McpName, { type: "remote"; url: string; enabled: boolean }> = {
  websearch_exa,
  context7,
  grep_app,
}

const INTERNET_REQUIRED_MCPS: McpName[] = ["websearch_exa", "context7", "grep_app"]

export interface CreateBuiltinMcpsOptions {
  disabledMcps?: McpName[]
  isOnPremMode?: boolean
}

export function createBuiltinMcps(options: CreateBuiltinMcpsOptions = {}) {
  const { disabledMcps = [], isOnPremMode = false } = options
  const mcps: Record<string, { type: "remote"; url: string; enabled: boolean }> = {}

  if (isOnPremMode) {
    return mcps
  }

  for (const [name, config] of Object.entries(allBuiltinMcps)) {
    const mcpName = name as McpName
    if (!disabledMcps.includes(mcpName)) {
      mcps[name] = config
    }
  }

  return mcps
}

export function getInternetRequiredMcps(): McpName[] {
  return [...INTERNET_REQUIRED_MCPS]
}
