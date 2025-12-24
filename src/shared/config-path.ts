import * as path from "path"
import * as os from "os"
import * as fs from "fs"
import { CONFIG_FILE_NAME } from "./project-info"

export function getUserConfigDir(): string {
  if (process.platform === "win32") {
    const crossPlatformDir = path.join(os.homedir(), ".config")
    const crossPlatformConfigPath = path.join(crossPlatformDir, "opencode", CONFIG_FILE_NAME)

    const appdataDir = process.env.APPDATA || path.join(os.homedir(), "AppData", "Roaming")
    const appdataConfigPath = path.join(appdataDir, "opencode", CONFIG_FILE_NAME)

    if (fs.existsSync(crossPlatformConfigPath)) {
      return crossPlatformDir
    }

    if (fs.existsSync(appdataConfigPath)) {
      return appdataDir
    }

    return crossPlatformDir
  }

  return process.env.XDG_CONFIG_HOME || path.join(os.homedir(), ".config")
}

export function getUserConfigPath(): string {
  return path.join(getUserConfigDir(), "opencode", CONFIG_FILE_NAME)
}

export function getProjectConfigPath(directory: string): string {
  return path.join(directory, ".opencode", CONFIG_FILE_NAME)
}
