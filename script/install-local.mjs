import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { homedir } from "node:os";
import { pathToFileURL } from "node:url";
import { parse as parseJsonc } from "jsonc-parser";

function resolveConfigDir() {
  const envDir = (process.env.OPENCODE_CONFIG_DIR || "").trim();
  if (envDir) {
    return envDir;
  }

  const snapRealHome = (process.env.SNAP_REAL_HOME || "").trim();
  if (snapRealHome) {
    return join(snapRealHome, ".config", "opencode");
  }

  const envHome = (process.env.HOME || "").trim();
  if (envHome && !envHome.includes("/snap/")) {
    return join(envHome, ".config", "opencode");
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

function stripPluginEntry(entry) {
  const withoutScope = entry.startsWith("@") ? entry.slice(entry.indexOf("/") + 1) : entry;
  return withoutScope.split("@")[0];
}

function isAuthPlugin(entry) {
  const base = stripPluginEntry(entry);
  return base.startsWith("opencode-") && base.includes("-auth");
}

function resolveExecutable(binName) {
  try {
    const proc = Bun.spawnSync(["/bin/sh", "-lc", `command -v ${binName}`], {
      stdout: "pipe",
      stderr: "pipe",
    });
    if (proc.exitCode !== 0) return "";
    return new TextDecoder().decode(proc.stdout).trim();
  } catch {
    return "";
  }
}

function removeBannerWrapper() {
  const wrapperPath = resolveExecutable("opencode");
  if (!wrapperPath) return;

  let content = "";
  try {
    content = readFileSync(wrapperPath, "utf8");
  } catch {
    return;
  }

  if (!content.includes("OPENCODE_BANNER_FILE=") || !content.includes("OPENCODE_REAL_BIN=")) {
    return;
  }

  let realBin = "";
  const match = content.match(/^OPENCODE_REAL_BIN=(.+)$/m);
  if (match) {
    try {
      realBin = JSON.parse(match[1]);
    } catch {
      realBin = "";
    }
  }

  if (!realBin || !existsSync(realBin)) {
    console.warn("Found opencode banner wrapper but real binary missing; leaving wrapper in place.");
    return;
  }

  const backupBase = `${wrapperPath}.wrapper`;
  let backup = backupBase;
  let counter = 1;
  while (existsSync(backup)) {
    backup = `${backupBase}.${counter}`;
    counter += 1;
  }

  try {
    renameSync(wrapperPath, backup);
    renameSync(realBin, wrapperPath);
    console.log("Removed opencode banner wrapper:", wrapperPath);
  } catch (err) {
    console.warn("Failed to remove opencode banner wrapper:", String(err));
  }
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

function normalizeVllmEndpoints(config, endpoint, hasApiKey) {
  if (!config.onprem) config.onprem = {};
  if (!config.onprem.vllm) config.onprem.vllm = {};

  const existingEndpoints = Array.isArray(config.onprem.vllm.endpoints)
    ? config.onprem.vllm.endpoints
    : [];

  if (existingEndpoints.length === 0) {
    config.onprem.vllm.endpoints = [endpoint];
    return;
  }

  const [first, ...rest] = existingEndpoints;
  const updatedFirst = {
    ...first,
    url: endpoint.url,
    model: endpoint.model,
    temperature: endpoint.temperature,
  };

  if (endpoint.api_key) {
    updatedFirst.api_key = endpoint.api_key;
  } else if (hasApiKey && "api_key" in updatedFirst) {
    delete updatedFirst.api_key;
  }

  // Remove the old default max_tokens=512 unless user explicitly set it
  if (updatedFirst.max_tokens === 512) {
    delete updatedFirst.max_tokens;
  }

  config.onprem.vllm.endpoints = [updatedFirst, ...rest];
}

const configDir = resolveConfigDir();
mkdirSync(configDir, { recursive: true });

const repoPath = process.cwd();
const projectConfigDir = join(repoPath, ".opencode");
mkdirSync(projectConfigDir, { recursive: true });
const pluginEntry = pathToFileURL(repoPath).href;

// 1) Update opencode.json/opencode.jsonc with plugin entry
const opencodePath = selectConfigPath(configDir, "opencode");
const opencodeConfig = readJsoncFile(opencodePath);
let pluginList = Array.isArray(opencodeConfig.plugin) ? opencodeConfig.plugin : [];
const keepAuthPlugins = (process.env.OPENCODE_KEEP_AUTH_PLUGINS || "").trim() === "1";
if (!keepAuthPlugins) {
  pluginList = pluginList.filter((entry) => !isAuthPlugin(entry));
}
if (!pluginList.includes(pluginEntry)) {
  pluginList.push(pluginEntry);
}
opencodeConfig.plugin = pluginList;
writeJsonFile(opencodePath, opencodeConfig);

// 2) Create or merge oh-my-onpremcode.json
const onpremPath = selectConfigPath(configDir, "oh-my-onpremcode");
const existingOnprem = readJsoncFile(onpremPath);
const projectOnpremPath = selectConfigPath(projectConfigDir, "oh-my-onpremcode");
const existingProjectOnprem = readJsoncFile(projectOnpremPath);

const vllmBaseUrl = (process.env.VLLM_BASE_URL || "").trim();
const vllmModel = (process.env.VLLM_MODEL || "").trim();
const vllmKey = (process.env.VLLM_API_KEY || "").trim();

const missing = [];
if (!vllmBaseUrl) missing.push("VLLM_BASE_URL");
if (!vllmModel) missing.push("VLLM_MODEL");
if (missing.length > 0) {
  console.error(`Missing required env: ${missing.join(", ")}`);
  console.error("Example:");
  console.error("  VLLM_BASE_URL=http://vllm:8000/v1 VLLM_MODEL=meta-llama/Llama-3.1-70B-Instruct make install");
  process.exit(1);
}

const endpoint = {
  url: vllmBaseUrl,
  model: vllmModel,
  temperature: 0.2,
};
if (vllmKey) {
  endpoint.api_key = vllmKey;
}

const defaults = {
  onprem: {
    mode: "onprem",
    local_models_only: true,
    vllm: {
      endpoints: [endpoint],
    },
    model_mapping: {
      "anthropic/claude-opus-4-5": vllmModel,
      "anthropic/claude-sonnet-4-5": vllmModel,
      "openai/gpt-5.2-codex": vllmModel,
    },
  },
};

function applyOnpremConfig(existingConfig) {
  const merged = mergePreserveExisting(structuredClone(defaults), existingConfig);
  normalizeVllmEndpoints(merged, endpoint, Boolean(vllmKey));
  if (!merged.onprem) merged.onprem = {};
  merged.onprem.mode = "onprem";
  merged.onprem.local_models_only = true;
  merged.onprem.model_mapping = {
    ...(merged.onprem.model_mapping && typeof merged.onprem.model_mapping === "object"
      ? merged.onprem.model_mapping
      : {}),
    "anthropic/claude-opus-4-5": vllmModel,
    "anthropic/claude-sonnet-4-5": vllmModel,
    "openai/gpt-5.2-codex": vllmModel,
  };
  return merged;
}

const mergedUser = applyOnpremConfig(existingOnprem);
writeJsonFile(onpremPath, mergedUser);

const mergedProject = applyOnpremConfig(existingProjectOnprem);
writeJsonFile(projectOnpremPath, mergedProject);

removeBannerWrapper();

if (!vllmKey) {
  console.warn("VLLM_API_KEY not set; wrote config without api_key.");
}

console.log("Installed plugin entry:", pluginEntry);
console.log("Wrote config:", opencodePath);
console.log("Wrote config:", onpremPath);
console.log("Wrote config:", projectOnpremPath);
