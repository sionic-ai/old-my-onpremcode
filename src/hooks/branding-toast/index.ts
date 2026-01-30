import type { PluginInput } from "@opencode-ai/plugin"
import { existsSync, readFileSync } from "node:fs"
import { isAbsolute, resolve } from "node:path"
import { log } from "../../shared/logger"
import type { BrandingConfig } from "../../config/schema"

interface BrandingToastOptions {
  branding?: BrandingConfig
}

function resolveLogoAscii(branding: BrandingConfig, baseDir: string): string | null {
  if (branding.logo_path) {
    const logoPath = isAbsolute(branding.logo_path)
      ? branding.logo_path
      : resolve(baseDir, branding.logo_path)
    if (existsSync(logoPath)) {
      try {
        const content = readFileSync(logoPath, "utf8").trimEnd()
        if (content) return content
      } catch (err) {
        log("[branding-toast] Failed to read logo_path", { path: logoPath, error: String(err) })
      }
    } else {
      log("[branding-toast] logo_path not found", { path: logoPath })
    }
  }

  if (branding.logo_ascii) {
    const ascii = branding.logo_ascii.trimEnd()
    return ascii.length > 0 ? ascii : null
  }

  return null
}

function buildBrandingMessage(branding: BrandingConfig, baseDir: string): string {
  const lines: string[] = []
  const logo = resolveLogoAscii(branding, baseDir)
  if (logo) lines.push(logo)
  if (branding.company_name) lines.push(branding.company_name)
  if (branding.welcome_message) lines.push(branding.welcome_message)
  return lines.join("\n")
}

export function createBrandingToastHook(ctx: PluginInput, options: BrandingToastOptions = {}) {
  const branding = options.branding
  if (!branding) return null

  let shown = false
  let overlayInterval: ReturnType<typeof setInterval> | null = null

  return {
    event: async ({ event }: { event: { type: string; properties?: unknown } }) => {
      if (event.type === "session.deleted") {
        if (overlayInterval) {
          clearInterval(overlayInterval)
          overlayInterval = null
        }
        return
      }
      if (event.type !== "session.created") return
      if (shown) return

      const props = event.properties as { info?: { parentID?: string } } | undefined
      if (props?.info?.parentID) return

      shown = true
      const title = branding.company_name ?? "Welcome"
      const message = buildBrandingMessage(branding, ctx.directory)

      if (!message) return

      const overlayEnabled =
        branding.banner_overlay ?? Boolean(branding.logo_ascii || branding.logo_path)
      const durationMs = branding.banner_duration_ms ?? 12000
      const refreshMs = branding.banner_refresh_ms ?? 11000

      const showBanner = async (): Promise<void> => {
        await ctx.client.tui
          .showToast({
            body: {
              title,
              message,
              variant: "info" as const,
              duration: durationMs,
            },
          })
          .catch(() => {})
      }

      await showBanner()

      if (overlayEnabled) {
        overlayInterval = setInterval(showBanner, refreshMs)
      }
    },
  }
}
