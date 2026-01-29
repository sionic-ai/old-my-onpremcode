import { websearch } from "./websearch"
import { context7 } from "./context7"
import { grep_app } from "./grep-app"
import type { McpName } from "./types"

export { McpNameSchema, type McpName } from "./types"

type RemoteMcpConfig = {
  type: "remote"
  url: string
  enabled: boolean
  headers?: Record<string, string>
  oauth?: false
}

const allBuiltinMcps: Record<McpName, RemoteMcpConfig> = {
  websearch,
  context7,
  grep_app,
}

const INTERNET_REQUIRED_MCPS: McpName[] = ["websearch", "context7", "grep_app"]

export interface CreateBuiltinMcpsOptions {
  disabledMcps?: McpName[]
  isOnPremMode?: boolean
}

export function createBuiltinMcps(options: CreateBuiltinMcpsOptions = {}) {
  const { disabledMcps = [], isOnPremMode = false } = options
  const mcps: Record<string, RemoteMcpConfig> = {}

  if (isOnPremMode) {
    return mcps
  }

  for (const [name, config] of Object.entries(allBuiltinMcps)) {
    if (!disabledMcps.includes(name as McpName)) {
      mcps[name] = config
    }
  }

  return mcps
}

export function getInternetRequiredMcps(): McpName[] {
  return [...INTERNET_REQUIRED_MCPS]
}
