#!/usr/bin/env bun
import { Command } from "commander"
import { install } from "./install"
import type { InstallArgs } from "./types"
import { PROJECT_NAME } from "../shared/project-info"

const packageJson = await import("../../package.json")
const VERSION = packageJson.version

const program = new Command()

program
  .name(PROJECT_NAME)
  .description("On-premise OpenCode plugin with local inference support for air-gapped environments")
  .version(VERSION, "-v, --version", "Show version number")

program
  .command("install")
  .description(`Install and configure ${PROJECT_NAME} with interactive setup`)
  .option("--no-tui", "Run in non-interactive mode (requires all options)")
  .option("--claude <value>", "Claude subscription: no, yes, max20")
  .option("--chatgpt <value>", "ChatGPT subscription: no, yes")
  .option("--gemini <value>", "Gemini integration: no, yes")
  .option("--skip-auth", "Skip authentication setup hints")
  .addHelpText("after", `
Examples:
  $ bunx ${PROJECT_NAME} install
  $ bunx ${PROJECT_NAME} install --no-tui --claude=max20 --chatgpt=yes --gemini=yes
  $ bunx ${PROJECT_NAME} install --no-tui --claude=no --chatgpt=no --gemini=no

Model Providers (On-Premise):
  Local vLLM  Primary inference via Kubernetes vLLM endpoints
  Ollama      Secondary local inference option
  Cloud APIs  Optional fallback if internet available
`)
  .action(async (options) => {
    const args: InstallArgs = {
      tui: options.tui !== false,
      claude: options.claude,
      chatgpt: options.chatgpt,
      gemini: options.gemini,
      skipAuth: options.skipAuth ?? false,
    }
    const exitCode = await install(args)
    process.exit(exitCode)
  })

program
  .command("version")
  .description("Show version information")
  .action(() => {
    console.log(`${PROJECT_NAME} v${VERSION}`)
  })

program.parse()
