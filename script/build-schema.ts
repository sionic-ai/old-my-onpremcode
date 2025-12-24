#!/usr/bin/env bun
import * as z from "zod"
import { OhMyOpenCodeConfigSchema } from "../src/config/schema"
import { GITHUB_RAW_URL, SCHEMA_FILE_NAME, PROJECT_NAME } from "../src/shared/project-info"

const SCHEMA_OUTPUT_PATH = `assets/${SCHEMA_FILE_NAME}`

async function main() {
  console.log("Generating JSON Schema...")

  const jsonSchema = z.toJSONSchema(OhMyOpenCodeConfigSchema, {
    io: "input",
    target: "draft-7",
  })

  const finalSchema = {
    $schema: "http://json-schema.org/draft-07/schema#",
    $id: `${GITHUB_RAW_URL}/assets/${SCHEMA_FILE_NAME}`,
    title: "Oh My OnPremCode Configuration",
    description: `Configuration schema for ${PROJECT_NAME} plugin`,
    ...jsonSchema,
  }

  await Bun.write(SCHEMA_OUTPUT_PATH, JSON.stringify(finalSchema, null, 2))

  console.log(`✓ JSON Schema generated: ${SCHEMA_OUTPUT_PATH}`)
}

main()
