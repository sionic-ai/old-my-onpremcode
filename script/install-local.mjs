import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { homedir } from "node:os";
import { pathToFileURL } from "node:url";
import { parse as parseJsonc } from "jsonc-parser";

function resolveConfigDir() {
  const envDir = (process.env.OPENCODE_CONFIG_DIR || "").trim();
  if (envDir) {
    return envDir;
  }
  return join(homedir(), ".config", "opencode");
}

function readJsoncFile(path) {
  if (!existsSync(path)) return {};
  const text = readFileSync(path, "utf8");
  const data = parseJsonc(text);
  if (!data || typeof data !== "object") return {};
  return data;
}

function writeJsonFile(path, data) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, JSON.stringify(data, null, 2) + "\n");
}

function selectConfigPath(configDir, baseName) {
  const jsoncPath = join(configDir, `${baseName}.jsonc`);
  if (existsSync(jsoncPath)) return jsoncPath;
  return join(configDir, `${baseName}.json`);
}

function mergePreserveExisting(target, source) {
  if (!source || typeof source !== "object") return target;
  for (const [key, value] of Object.entries(source)) {
    if (Array.isArray(value)) {
      if (value.length > 0) {
        target[key] = value;
      }
      continue;
    }
    if (value && typeof value === "object" && !Array.isArray(value)) {
      if (!target[key] || typeof target[key] !== "object" || Array.isArray(target[key])) {
        target[key] = {};
      }
      mergePreserveExisting(target[key], value);
      continue;
    }
    target[key] = value;
  }
  return target;
}

const configDir = resolveConfigDir();
mkdirSync(configDir, { recursive: true });

const repoPath = process.cwd();
const pluginEntry = pathToFileURL(repoPath).href;

// 1) Update opencode.json/opencode.jsonc with plugin entry
const opencodePath = selectConfigPath(configDir, "opencode");
const opencodeConfig = readJsoncFile(opencodePath);
const pluginList = Array.isArray(opencodeConfig.plugin) ? opencodeConfig.plugin : [];
if (!pluginList.includes(pluginEntry)) {
  pluginList.push(pluginEntry);
}
opencodeConfig.plugin = pluginList;
writeJsonFile(opencodePath, opencodeConfig);

// 2) Create or merge oh-my-onpremcode.json
const onpremPath = selectConfigPath(configDir, "oh-my-onpremcode");
const existingOnprem = readJsoncFile(onpremPath);

const openrouterBaseUrl = (process.env.OPENROUTER_BASE_URL || "https://openrouter.ai/api/v1").trim();
const openrouterModel = (process.env.OPENROUTER_MODEL || "z-ai/glm-4.7-flash").trim();
const openrouterKey = (process.env.OPENROUTER_API_KEY || "").trim();

const endpoint = {
  url: openrouterBaseUrl,
  model: openrouterModel,
  max_tokens: 512,
  temperature: 0.2,
};
if (openrouterKey) {
  endpoint.api_key = openrouterKey;
}

const defaults = {
  onprem: {
    mode: "onprem",
    vllm: {
      endpoints: [endpoint],
    },
    model_mapping: {
      "anthropic/claude-opus-4-5": openrouterModel,
      "anthropic/claude-sonnet-4-5": openrouterModel,
      "openai/gpt-5.2-codex": openrouterModel,
    },
  },
};

const merged = mergePreserveExisting(structuredClone(defaults), existingOnprem);
writeJsonFile(onpremPath, merged);

if (!openrouterKey) {
  console.warn("OPENROUTER_API_KEY not set; wrote config without api_key.");
}

console.log("Installed plugin entry:", pluginEntry);
console.log("Wrote config:", opencodePath);
console.log("Wrote config:", onpremPath);
