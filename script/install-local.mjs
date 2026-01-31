import { chmodSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync, accessSync, constants } from "node:fs";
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

function isExecutable(path) {
  try {
    accessSync(path, constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

async function installBannerWrapper(configDir, branding, localEndpoint, forkBinDefault) {
  const wrapperEnabled = (process.env.OPENCODE_BANNER_WRAPPER || "1").trim() !== "0";
  if (!wrapperEnabled) return;

  const defaultBanner = [
    "          ___",
    "      ___/   \\___",
    "     /           \\",
    "    /             \\",
    "    \\             /",
    "     \\___________/",
    "",
    "     하나은행",
    "하나로 연결된 모두의 금융을 기술로 실현하는 하나금융TI.",
  ].join("\n");

  const forkCandidate = (process.env.OPENCODE_FORK_BIN || "").trim() || (forkBinDefault || "").trim();
  const opencodeReal =
    (process.env.OPENCODE_REAL_BIN || "").trim() ||
    (process.env.OPENCODE_BIN_PATH || "").trim() ||
    resolveExecutable("opencode") ||
    forkCandidate;

  if (!opencodeReal) {
    console.warn("OPENCODE_BANNER_WRAPPER enabled but opencode not found; skipping wrapper install.");
    return;
  }

  const bannerText =
    (process.env.OPENCODE_BANNER_TEXT || "").trim() ||
    [branding?.logo_ascii, branding?.company_name, branding?.welcome_message]
      .filter(Boolean)
      .join("\n")
      .trim() ||
    defaultBanner;

  if (!bannerText) {
    return;
  }

  const bannerPath = join(configDir, "oh-my-onpremcode.banner.txt");
  writeFileSync(bannerPath, bannerText + "\n");

  let wrapperTarget =
    (process.env.OPENCODE_WRAPPER_PATH || "").trim() ||
    opencodeReal;

  let wrapperRealBin = opencodeReal;
  if (wrapperTarget === opencodeReal) {
    const backup = `${opencodeReal}.real`;
    if (!existsSync(backup)) {
      try {
        renameSync(opencodeReal, backup);
      } catch (err) {
        console.warn("Failed to move opencode binary for wrapper install:", String(err));
      }
    }
    if (existsSync(backup)) {
      wrapperRealBin = backup;
    } else {
      // fallback to ~/.local/bin to avoid overwriting
      wrapperTarget = join(homedir(), ".local", "bin", "opencode");
    }
  }

  mkdirSync(dirname(wrapperTarget), { recursive: true });

  const wrapperLocalEndpoint = (process.env.OPENCODE_LOCAL_ENDPOINT || "").trim() ||
    (process.env.VLLM_BASE_URL || "").trim() ||
    (localEndpoint || "").trim();
  const wrapperLocalModel = (process.env.OPENCODE_LOCAL_MODEL || "").trim() ||
    (process.env.VLLM_MODEL || "").trim();
  const wrapperForkBin = (process.env.OPENCODE_FORK_BIN || "").trim() || (forkBinDefault || "").trim();

  const wrapperScript = `#!/usr/bin/env bash
set -euo pipefail
if [[ -z "\${LANG:-}" ]]; then export LANG="C.UTF-8"; fi
if [[ -z "\${LC_ALL:-}" ]]; then export LC_ALL="C.UTF-8"; fi

OPENCODE_REAL_BIN_DEFAULT=${JSON.stringify(wrapperRealBin)}
OPENCODE_REAL_BIN="\${OPENCODE_REAL_BIN:-\${OPENCODE_REAL_BIN_DEFAULT}}"
OPENCODE_BANNER_FILE=${JSON.stringify(bannerPath)}
OPENCODE_LOCAL_ENDPOINT_DEFAULT=${JSON.stringify(wrapperLocalEndpoint)}
OPENCODE_LOCAL_MODEL_DEFAULT=${JSON.stringify(wrapperLocalModel)}
OPENCODE_FORK_BIN_DEFAULT=${JSON.stringify(wrapperForkBin)}

OPENCODE_BANNER_NO_TMUX=\${OPENCODE_BANNER_NO_TMUX:-}
OPENCODE_FORK_BIN=\${OPENCODE_FORK_BIN:-\${OPENCODE_FORK_BIN_DEFAULT}}
OPENCODE_REQUIRE_FORK=\${OPENCODE_REQUIRE_FORK:-1}
if [[ -z "\${OPENCODE_FORK_BIN}" && -x "\${HOME}/.local/bin/opencode-fork" ]]; then
  OPENCODE_FORK_BIN="\${HOME}/.local/bin/opencode-fork"
fi
if [[ -n "\${OPENCODE_FORK_BIN}" ]]; then
  if [[ ! -x "\${OPENCODE_FORK_BIN}" ]]; then
    echo "error: OPENCODE_FORK_BIN is not executable: \${OPENCODE_FORK_BIN}" >&2
    exit 1
  fi
  OPENCODE_REAL_BIN="\${OPENCODE_FORK_BIN}"
elif [[ "\${OPENCODE_REQUIRE_FORK}" != "0" ]]; then
  echo "error: opencode fork binary not found. Set OPENCODE_FORK_BIN or install ~/.local/bin/opencode-fork." >&2
  exit 1
fi
if [[ -z "\${OPENCODE_REAL_BIN}" ]]; then
  echo "OPENCODE_REAL_BIN not set" >&2
  exit 1
fi

OPENCODE_LOCAL_ENDPOINT="\${OPENCODE_LOCAL_ENDPOINT:-\${OPENCODE_LOCAL_ENDPOINT_DEFAULT}}"
if [[ -z "\${LOCAL_ENDPOINT:-}" && -n "\${OPENCODE_LOCAL_ENDPOINT}" ]]; then
  export LOCAL_ENDPOINT="\${OPENCODE_LOCAL_ENDPOINT}"
fi
OPENCODE_LOCAL_MODEL="\${OPENCODE_LOCAL_MODEL:-\${OPENCODE_LOCAL_MODEL_DEFAULT}}"
if [[ -z "\${OPENCODE_LOCAL_MODEL}" && -n "\${VLLM_MODEL:-}" ]]; then
  OPENCODE_LOCAL_MODEL="\${VLLM_MODEL}"
fi
if [[ -n "\${OPENCODE_LOCAL_MODEL}" ]]; then
  export OPENCODE_LOCAL_MODEL
fi

banner=""
if [[ -n "\${OPENCODE_BANNER_FILE}" && -f "\${OPENCODE_BANNER_FILE}" ]]; then
  banner="$(cat "\${OPENCODE_BANNER_FILE}")"
fi
if [[ -z "\${banner}" && -n "\${OPENCODE_BANNER_TEXT:-}" ]]; then
  banner="\${OPENCODE_BANNER_TEXT}"
fi

if [[ -z "\${banner}" ]]; then
  exec "\${OPENCODE_REAL_BIN}" "$@"
fi

if [[ "\${OPENCODE_BANNER_NO_TMUX}" == "1" ]]; then
  printf "%s\\n" "\${banner}"
  exec "\${OPENCODE_REAL_BIN}" "$@"
fi

  if command -v tmux >/dev/null 2>&1; then
    signal="opencode-exit-$$"
    if [[ -z "\${TMUX:-}" ]]; then
      session="opencode-banner-$$"
      signal="opencode-exit-\${session}"
    fi
    tmpfile="$(mktemp)"
    printf "%s\\n" "\${banner}" > "\${tmpfile}"
    content_lines="$(printf "%s\\n" "\${banner}" | wc -l | tr -d ' ')"
    if [[ -z "\${content_lines}" || "\${content_lines}" -lt 1 ]]; then
      content_lines=5
    fi
    total_lines="$(tput lines 2>/dev/null || echo 40)"
    min_opencode_lines="\${OPENCODE_MIN_LINES:-6}"
    default_banner_lines=$((total_lines - min_opencode_lines))
    if [[ "\${default_banner_lines}" -lt 0 ]]; then default_banner_lines=0; fi
    if [[ "\${default_banner_lines}" -lt "\${content_lines}" ]]; then
      default_banner_lines=$((content_lines + 2))
    fi
    banner_lines="\${OPENCODE_BANNER_LINES:-\${default_banner_lines}}"
    if [[ "\${total_lines}" -gt "\${min_opencode_lines}" ]]; then
      max_banner=$((total_lines - min_opencode_lines))
      if [[ "\${banner_lines}" -gt "\${max_banner}" ]]; then
        banner_lines="\${max_banner}"
      fi
    fi
    if [[ "\${banner_lines}" -lt "\${content_lines}" ]]; then
      banner_lines="\${content_lines}"
    fi

    cmd=( "\${OPENCODE_REAL_BIN}" "$@" )
    printf -v opencode_cmd '%q ' "\${cmd[@]}"

    export BANNER_FILE="\${tmpfile}"
    export SIGNAL="\${signal}"
    export BANNER_CENTER="\${OPENCODE_BANNER_CENTER:-1}"
    banner_script="$(mktemp)"
    cat > "\${banner_script}" <<'BANNER_SCRIPT'
set -e
stty -echo
clear
pane_lines=$(tput lines 2>/dev/null || echo 20)
pane_cols=$(tput cols 2>/dev/null || echo 80)
content_lines=$(cat "\${BANNER_FILE}" | wc -l | tr -d " ")
if [[ -z "\${content_lines}" || "\${content_lines}" -lt 1 ]]; then content_lines=1; fi
pad_top=$(( (pane_lines - content_lines) / 2 ))
if [[ "\${pad_top}" -lt 0 ]]; then pad_top=0; fi
if [[ "\${BANNER_CENTER:-1}" != "0" ]]; then
  maxw=$(cat "\${BANNER_FILE}" | awk "{ if (length>max) max=length } END { print max }")
  if [[ -z "\${maxw}" ]]; then maxw=0; fi
  pad_left=$(( (pane_cols - maxw) / 2 ))
  if [[ "\${pad_left}" -lt 0 ]]; then pad_left=0; fi
else
  pad_left=0
fi
for ((i=0; i<pad_top; i++)); do printf "\n"; done
while IFS= read -r line; do
  printf "%*s%s\n" "\${pad_left}" "" "\${line}"
done < "\${BANNER_FILE}"
tmux wait-for "\${SIGNAL}"
BANNER_SCRIPT
    chmod +x "\${banner_script}"
    if [[ -z "\${TMUX:-}" ]]; then
      opencode_pane=$(tmux new-session -d -P -F "#{pane_id}" -s "\${session}" "bash -lc '\${opencode_cmd}; tmux wait-for -S \${signal}'")
      banner_pane=$(tmux split-window -v -b -P -F "#{pane_id}" -t "\${session}" -l "\${banner_lines}" "bash -lc '\${banner_script}'")
      tmux set-option -t "\${session}" status off >/dev/null
      tmux set-option -t "\${session}" pane-border-status off >/dev/null
      tmux set-option -t "\${session}" mouse off >/dev/null
      tmux set-window-option -t "\${session}" synchronize-panes off >/dev/null
      tmux select-pane -t "\${opencode_pane}" >/dev/null
      tmux attach -t "\${session}"
      rm -f "\${tmpfile}" "\${banner_script}"
      exit 0
    fi

    if [[ "\${OPENCODE_BANNER_IN_TMUX:-1}" != "0" ]]; then
      current_pane=$(tmux display-message -p "#{pane_id}")
      banner_pane=$(tmux split-window -v -b -P -F "#{pane_id}" -l "\${banner_lines}" "bash -lc '\${banner_script}'")
      tmux select-pane -t "\${current_pane}" >/dev/null
      "\${OPENCODE_REAL_BIN}" "$@"
      code=$?
      tmux wait-for -S "\${signal}" 2>/dev/null || true
      tmux kill-pane -t "\${banner_pane}" 2>/dev/null || true
      rm -f "\${tmpfile}" "\${banner_script}"
      exit $code
    fi
  fi

exec "\${OPENCODE_REAL_BIN}" "$@"
`;

  writeFileSync(wrapperTarget, wrapperScript);
  try {
    chmodSync(wrapperTarget, 0o755);
  } catch {}

  console.log("Installed opencode banner wrapper:", wrapperTarget);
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

const merged = mergePreserveExisting(structuredClone(defaults), existingOnprem);
normalizeVllmEndpoints(merged, endpoint, Boolean(vllmKey));
writeJsonFile(onpremPath, merged);

const forkBinDefault =
  (process.env.OPENCODE_FORK_BIN || "").trim() ||
  (isExecutable(join(repoPath, "..", "opencode", "opencode")) ? join(repoPath, "..", "opencode", "opencode") : "") ||
  (isExecutable(join(repoPath, ".offline", "bin", "opencode-fork")) ? join(repoPath, ".offline", "bin", "opencode-fork") : "");

await installBannerWrapper(configDir, merged.onprem?.branding, vllmBaseUrl, forkBinDefault);

if (!vllmKey) {
  console.warn("VLLM_API_KEY not set; wrote config without api_key.");
}

console.log("Installed plugin entry:", pluginEntry);
console.log("Wrote config:", opencodePath);
console.log("Wrote config:", onpremPath);
