import { websearch } from "./websearch"
import { context7 } from "./context7"
import { grep_app } from "./grep-app"
import type { McpName, AnyMcpName } from "./types"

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
  disabledMcps?: AnyMcpName[]
  isOnPremMode?: boolean
}

export function createBuiltinMcps(): Record<string, RemoteMcpConfig>
export function createBuiltinMcps(disabledMcps: AnyMcpName[]): Record<string, RemoteMcpConfig>
export function createBuiltinMcps(options: CreateBuiltinMcpsOptions): Record<string, RemoteMcpConfig>
export function createBuiltinMcps(
  options: CreateBuiltinMcpsOptions | AnyMcpName[] = {}
): Record<string, RemoteMcpConfig> {
  const resolvedOptions = Array.isArray(options) ? { disabledMcps: options } : options
  const { disabledMcps = [], isOnPremMode = false } = resolvedOptions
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
