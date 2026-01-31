<div align="center">

<img src=".github/assets/hero-banner.png" alt="OH MY ONPREM CODE - Steroids for your onprem. Ship faster." width="100%" />

</div>

# Oh My OnPremCode

> On-premise OpenCode plugin with local inference support for air-gapped environments.

<div align="center">

[![GitHub Release](https://img.shields.io/github/v/release/sionic-ai/oh-my-onpremcode?color=369eff&labelColor=black&logo=github&style=flat-square)](https://github.com/sionic-ai/oh-my-onpremcode/releases)
[![License](https://img.shields.io/badge/license-MIT-white?labelColor=black&style=flat-square)](https://github.com/sionic-ai/oh-my-onpremcode/blob/master/LICENSE)

</div>

---

## Overview

**oh-my-onpremcode** is a fork of [oh-my-opencode](https://github.com/code-yeongyu/oh-my-opencode) designed for **enterprise on-premise deployments**. It enables AI-assisted development in air-gapped environments without internet access.

### Key Features

- **Local Inference**: Connect to vLLM instances running in your Kubernetes cluster
- **Ollama Support**: Use local models via Ollama as a fallback
- **Air-Gapped Ready**: All internet-dependent features auto-disable in on-prem mode
- **Model Mapping**: Map cloud model names to your local model endpoints
- **Custom Branding**: Display your company logo and welcome message
- **K8s Service Discovery**: Auto-discover vLLM services in your cluster

---

## Table of Contents

- [Quick Start](#quick-start)
- [Configuration](#configuration)
  - [Deployment Modes](#deployment-modes)
  - [vLLM Configuration](#vllm-configuration)
  - [OpenRouter (OpenAI-Compatible) Example](#openrouter-openai-compatible-example)
  - [Ollama Configuration](#ollama-configuration)
  - [Model Mapping](#model-mapping)
  - [Custom Branding](#custom-branding)
- [On-Prem Mode Behavior](#on-prem-mode-behavior)
- [Agent Configuration](#agent-configuration)
- [Full Configuration Reference](#full-configuration-reference)
- [Deployment Guide](#deployment-guide)
- [Troubleshooting](#troubleshooting)
- [Migration from oh-my-opencode](#migration-from-oh-my-opencode)

---

## Quick Start

### Installation

```bash
# Add to your OpenCode config (~/.config/opencode/opencode.json)
{
  "plugin": ["oh-my-onpremcode"]
}
```

### Automated Install (Makefile)

This performs steps 1-3 automatically: installs OpenCode (if missing), installs deps, builds, and writes config files.

```bash
VLLM_BASE_URL=http://vllm:8000/v1 \
VLLM_MODEL=meta-llama/Llama-3.1-70B-Instruct \
VLLM_API_KEY=optional-api-key \
make install
```

Notes:
- `VLLM_BASE_URL` and `VLLM_MODEL` are required.
- `VLLM_API_KEY` is optional.
- Set `OPENCODE_CONFIG_DIR=/custom/dir` to target a non-default config path.
- Set `OPENCODE_INSTALL=0` to skip installing OpenCode automatically (air-gapped/offline).
- Set `OPENCODE_VERSION=x.y.z` to pin a specific OpenCode version (online install only).
- By default, auth plugins are removed from OpenCode config to avoid cookie auth warnings. Set `OPENCODE_KEEP_AUTH_PLUGINS=1` to keep them.
- If `onprem.branding` is set, `make install` also installs a small opencode wrapper that shows the Hana TI banner above the TUI using tmux. Disable with `OPENCODE_BANNER_WRAPPER=0`.
- By default, the wrapper replaces your `opencode` binary and moves the original to `opencode.real`. You can override the wrapper location with `OPENCODE_WRAPPER_PATH`.
- The wrapper exports `LOCAL_ENDPOINT` (from `OPENCODE_LOCAL_ENDPOINT` or `VLLM_BASE_URL`) so forked OpenCode binaries can resolve local agents.
- If you want the wrapper to always use a forked binary, set `OPENCODE_FORK_BIN=/path/to/opencode-fork` when running `make install`.
- The installer auto-detects a forked binary at `../opencode/opencode` (sibling repo) or `.offline/bin/opencode-fork` and will use it by default if found.
- By default, `make install` requires a forked `opencode` binary and will not download the stock installer. Set `OPENCODE_REQUIRE_FORK=0` to allow stock OpenCode installs.
- If `tmux` is missing, `make install` will attempt to install it (when online) so the banner can be pinned above OpenCode.
- Set `BUN_INSTALL=0` to skip installing Bun automatically (air-gapped/offline).
- Set `BUN_INSTALL_METHOD=apt` or `BUN_APT=1` to install Bun via `apt-get` when online.
- If you use snap-packaged Bun, `make install` will prefer `SNAP_REAL_HOME` so configs land in your real home directory.
- If Bun was installed via the curl installer, open a new shell or run `source ~/.bashrc` (or `export PATH="$HOME/.bun/bin:$PATH"`) to use `bun` in your current session.

#### Environment Variables

| Variable | Required | Description |
|----------|----------|-------------|
| `VLLM_BASE_URL` | yes | vLLM OpenAI-compatible base URL (e.g., `http://vllm:8000/v1`) |
| `VLLM_MODEL` | yes | vLLM model name (e.g., `meta-llama/Llama-3.1-70B-Instruct`) |
| `VLLM_API_KEY` | no | Optional API key for vLLM gateway/auth |
| `OPENCODE_CONFIG_DIR` | no | Override config dir (default: `~/.config/opencode`) |
| `OPENCODE_INSTALL` | no | Set `0` to skip auto-installing OpenCode |
| `OPENCODE_BIN_PATH` | no | Path to a local OpenCode binary (used when offline) |
| `OPENCODE_VERSION` | no | Pin OpenCode version when installing online |
| `OPENCODE_KEEP_AUTH_PLUGINS` | no | Set `1` to keep auth plugins in OpenCode config |
| `OPENCODE_BANNER_WRAPPER` | no | Set `0` to skip installing the Hana TI banner wrapper |
| `OPENCODE_REAL_BIN` | no | Explicit path to the real opencode binary for the wrapper |
| `OPENCODE_WRAPPER_PATH` | no | Where to install the wrapper (default: `~/.local/bin/opencode`) |
| `OPENCODE_BANNER_TEXT` | no | Inline banner text (overrides branding logo text) |
| `OPENCODE_BANNER_NO_TMUX` | no | Set `1` to run without tmux (prints banner once, then exec) |
| `OPENCODE_BANNER_IN_TMUX` | no | Set `0` to disable banner when already inside tmux (default: enabled) |
| `OPENCODE_BANNER_LINES` | no | Force banner pane height (lines) |
| `OPENCODE_MIN_LINES` | no | Minimum lines to keep for OpenCode pane (default: 6) |
| `OPENCODE_BANNER_CENTER` | no | Set `0` to disable center alignment (default: centered) |
| `OPENCODE_FORK_BIN` | no | Path to a locally built OpenCode fork binary (overrides the real opencode binary) |
| `OPENCODE_LOCAL_ENDPOINT` | no | Overrides `LOCAL_ENDPOINT` for forked OpenCode binaries (default: `VLLM_BASE_URL`) |
| `OPENCODE_LOCAL_MODEL` | no | Fallback local model ID for forked OpenCode (default: `VLLM_MODEL`) |
| `OPENCODE_REQUIRE_FORK` | no | Set `0` to allow using the stock binary when a fork is not found (default: require fork) |
| `OFFLINE` | no | Set `1` to skip network install steps and prefer local artifacts |
| `BUN_INSTALL` | no | Set `0` to skip auto-installing Bun |
| `BUN_BIN_PATH` | no | Path to a local Bun binary (used when offline) |
| `BUN_INSTALL_METHOD` | no | `curl` (default) or `apt` |
| `BUN_APT` | no | Set `1` to use `apt-get` for Bun install |
| `SKIP_DEPS` | no | Set `1` to skip `bun install` (use existing `node_modules`) |
| `SKIP_BUILD` | no | Set `1` to skip `bun run build` (use existing `dist/`) |

#### Offline / Air-Gapped Install

1) On a connected machine (creates an offline bundle):

```bash
make bundle-offline
```

This generates `oh-my-onpremcode-offline.tgz` including `node_modules` and `dist/`.
If you set `OPENCODE_BIN_PATH` and/or `BUN_BIN_PATH`, those binaries are bundled into `.offline/bin/`.

2) Copy the bundle + OpenCode binary to the air-gapped host.

3) On the air-gapped host:

```bash
tar -xzf oh-my-onpremcode-offline.tgz
cd oh-my-onpremcode

OPENCODE_BIN_PATH=/path/to/opencode \
BUN_BIN_PATH=/path/to/bun \
OFFLINE=1 \
VLLM_BASE_URL=http://vllm:8000/v1 \
VLLM_MODEL=meta-llama/Llama-3.1-70B-Instruct \
make install
```

Notes:
- `OFFLINE=1` skips network installs and uses existing `node_modules`/`dist`.
- If `opencode` is already on PATH, you can omit `OPENCODE_BIN_PATH`.
- If `.offline/bin/opencode` or `.offline/bin/bun` exist (from `bundle-offline`), `make install` will use them automatically.
- If `~/.local/bin/opencode-fork` exists, the banner wrapper will prefer it unless `OPENCODE_FORK_BIN` is set.

#### Troubleshooting

- **`Error: agent coder not found` when running the forked binary**
  - The fork relies on a reachable local endpoint to populate models (`/v1/models`). Make sure `VLLM_BASE_URL` (or `OPENCODE_LOCAL_ENDPOINT`) points to a reachable vLLM endpoint.

#### Pin OpenCode Version (Online)

If you want a fixed OpenCode version on connected hosts:

```bash
OPENCODE_VERSION=1.1.45 \
VLLM_BASE_URL=http://vllm:8000/v1 \
VLLM_MODEL=meta-llama/Llama-3.1-70B-Instruct \
make install
```

This uses the official install script with a pinned `VERSION`. For air-gapped installs, bundle a specific `opencode` binary and provide it via `OPENCODE_BIN_PATH` or `.offline/bin/opencode`.

#### Docker Image

Build a Docker image that includes Bun, OpenCode, and this plugin:

```bash
make docker-build BUNDLE_IMAGE=oh-my-onpremcode:latest
```

Run with vLLM settings:

```bash
docker run --rm -it \
  -e VLLM_BASE_URL=http://vllm:8000/v1 \
  -e VLLM_MODEL=meta-llama/Llama-3.1-70B-Instruct \
  oh-my-onpremcode:latest
```

Notes:
- Image build requires network access to fetch base images and installers.
- For fully air-gapped environments, build the image on a connected machine and import it via `docker save`/`docker load`.

### Basic On-Prem Configuration

Create `~/.config/opencode/oh-my-onpremcode.json`:

```json
{
  "$schema": "https://raw.githubusercontent.com/sionic-ai/oh-my-onpremcode/master/assets/oh-my-onpremcode.schema.json",
  "onprem": {
    "mode": "onprem",
    "local_models_only": true,
    "vllm": {
      "endpoints": [
        {
          "url": "http://vllm-service.default.svc.cluster.local:8000/v1",
          "model": "meta-llama/Llama-3.1-70B-Instruct"
        }
      ]
    },
    "model_mapping": {
      "anthropic/claude-opus-4-5": "meta-llama/Llama-3.1-70B-Instruct",
      "anthropic/claude-sonnet-4-5": "meta-llama/Llama-3.1-70B-Instruct",
      "openai/gpt-5.2": "meta-llama/Llama-3.1-70B-Instruct"
    }
  }
}
```

### Run

```bash
opencode run "Say OK" -m vllm/z-ai/glm-4.7-flash
```

---

## Configuration

### Deployment Modes

| Mode | Description |
|------|-------------|
| `cloud` | Default mode. Uses cloud APIs (Anthropic, OpenAI, Google) |
| `onprem` | On-premise mode. Uses local inference, disables internet features |

### vLLM Configuration

Connect to vLLM instances serving OpenAI-compatible API:

```json
{
  "onprem": {
    "mode": "onprem",
    "local_models_only": true,
    "vllm": {
      "endpoints": [
        {
          "url": "http://vllm-service:8000/v1",
          "model": "meta-llama/Llama-3.1-70B-Instruct",
          "api_key": "optional-api-key",
          "max_tokens": 4096,
          "temperature": 0.7
        }
      ],
      "k8s_namespace": "ml-inference",
      "k8s_service_name": "vllm-service",
      "k8s_port": 8000,
      "auto_discover": true
    }
  }
}
```

#### vLLM Endpoint Options

| Option | Type | Description |
|--------|------|-------------|
| `url` | string | Full URL to vLLM OpenAI-compatible endpoint |
| `model` | string | Model name to use (or "auto" to use request model) |
| `api_key` | string | Optional API key for authentication |
| `max_tokens` | number | Maximum tokens for completion |
| `temperature` | number | Sampling temperature (0-2) |

#### OpenRouter (OpenAI-Compatible) Example

OpenRouter provides an OpenAI-compatible API. You can point the vLLM endpoint to the OpenRouter base URL:

```json
{
  "onprem": {
    "mode": "onprem",
    "local_models_only": true,
    "vllm": {
      "endpoints": [
        {
          "url": "https://openrouter.ai/api/v1",
          "model": "z-ai/glm-4.7-flash",
          "api_key": "YOUR_OPENROUTER_API_KEY",
          "max_tokens": 512,
          "temperature": 0.2
        }
      ]
    },
    "model_mapping": {
      "anthropic/claude-opus-4-5": "z-ai/glm-4.7-flash",
      "anthropic/claude-sonnet-4-5": "z-ai/glm-4.7-flash",
      "openai/gpt-5.2-codex": "z-ai/glm-4.7-flash"
    }
  }
}
```

Notes:
- For `z-ai/glm-4.7-flash`, use `max_tokens` >= 512 to avoid empty content.
- On-prem mode disables internet-dependent MCPs; OpenRouter still works as an inference endpoint.

#### Kubernetes Auto-Discovery

When `auto_discover` is enabled, the plugin automatically constructs the vLLM endpoint URL using K8s service DNS:

```
http://{k8s_service_name}.{k8s_namespace}.svc.cluster.local:{k8s_port}/v1
```

### Ollama Configuration

Use Ollama as a secondary local inference option:

```json
{
  "onprem": {
    "mode": "onprem",
    "ollama": {
      "enabled": true,
      "host": "localhost",
      "port": 11434,
      "models": ["llama3.1:70b", "codellama:34b"]
    }
  }
}
```

| Option | Type | Default | Description |
|--------|------|---------|-------------|
| `enabled` | boolean | false | Enable Ollama integration |
| `host` | string | "localhost" | Ollama server hostname |
| `port` | number | 11434 | Ollama server port |
| `models` | string[] | [] | List of available models |

### Model Mapping

Map cloud model identifiers to your local models:

```json
{
  "onprem": {
    "model_mapping": {
      "anthropic/claude-opus-4-5": "meta-llama/Llama-3.1-70B-Instruct",
      "anthropic/claude-sonnet-4-5": "meta-llama/Llama-3.1-8B-Instruct",
      "openai/gpt-5.2": "Qwen/Qwen2.5-72B-Instruct",
      "google/gemini-3-pro-high": "meta-llama/Llama-3.1-70B-Instruct"
    }
  }
}
```

This allows existing agent configurations to work seamlessly with your local models.

### Local Models Only (vLLM/Ollama)

When enabled, only local providers (vLLM/Ollama) and their currently available models are exposed to OpenCode (e.g., `/models` shows vLLM models only). This is useful for strict on-prem deployments.

```json
{
  "onprem": {
    "mode": "onprem",
    "local_models_only": true
  }
}
```

### Custom Branding

Display your company branding in the terminal:

```json
{
  "onprem": {
    "branding": {
      "company_name": "Sionic AI",
      "welcome_message": "Welcome to Sionic AI Development Environment",
      "primary_color": "#0066CC",
      "logo_ascii": "  _____ _             _        \n / ____(_)           (_)       \n| (___  _  ___  _ __  _  ___   \n \\___ \\| |/ _ \\| '_ \\| |/ __|  \n ____) | | (_) | | | | | (__   \n|_____/|_|\\___/|_| |_|_|\\___|  "
    }
  }
}
```

| Option | Description |
|--------|-------------|
| `company_name` | Displayed in startup toast |
| `welcome_message` | Custom welcome message |
| `primary_color` | Hex color for UI elements |
| `logo_ascii` | ASCII art logo for terminal |
| `logo_path` | Path to logo file |
| `banner_overlay` | Re-show branding toast periodically to visually cover the OpenCode header |
| `banner_duration_ms` | Toast duration (ms) for overlay banner |
| `banner_refresh_ms` | Refresh interval (ms) for overlay banner |

Notes:
- Branding is shown as a startup toast. `banner_overlay` repeatedly shows a toast to visually cover the OpenCode header (best-effort overlay).
- For a true header replacement, the install script wraps `opencode` and runs it inside a tmux split. The banner takes most of the screen and the OpenCode pane is kept minimal so the OpenCode logo doesn't appear. This requires `tmux` on the host.
- The wrapper uses the Hana TI ASCII banner by default; override with `OPENCODE_BANNER_TEXT` or set your own `branding.logo_ascii`.

#### Hana TI (Emoji + ASCII) Example

```json
{
  "onprem": {
    "branding": {
      "company_name": "Hana TI",
      "logo_ascii": "   🔴\n🟢🟢🟢🟢🟢🟢🟢\n     🟢\n\nH H  A  N  N  A   TTTTT  III\nH H A A NN N A A    T     I\nHHH AAA N NN AAA    T     I\nH H A A N  N A A    T     I\nH H A A N  N A A    T    III",
      "welcome_message": "하나로 연결된 모두의 금융을 기술로 실현하는 하나금융TI.",
      "banner_overlay": true,
      "banner_duration_ms": 12000,
      "banner_refresh_ms": 11000
    }
  }
}
```

---

## On-Prem Mode Behavior

When `mode` is set to `"onprem"`, the following features are automatically disabled:

| Feature | Status | Reason |
|---------|--------|--------|
| context7 MCP | Disabled | Requires internet |
| websearch_exa MCP | Disabled | Requires internet |
| grep_app MCP | Disabled | Requires internet |
| Google OAuth | Disabled | Requires internet |
| Auto-update checker | Limited | Requires npm registry |
| Claude Code MCP loader | Disabled | External MCPs may require internet |

All local features continue to work normally:
- LSP tools (hover, goto definition, references, rename, etc.)
- AST-grep search and replace
- File operations (grep, glob)
- Background agents
- Todo management
- Session recovery

---

## Agent Configuration

Override agent models to use your local endpoints:

```json
{
  "agents": {
    "Sisyphus": {
      "model": "vllm/meta-llama/Llama-3.1-70B-Instruct"
    },
    "oracle": {
      "model": "vllm/Qwen/Qwen2.5-72B-Instruct"
    },
    "librarian": {
      "model": "vllm/meta-llama/Llama-3.1-70B-Instruct"
    },
    "explore": {
      "model": "ollama/llama3.1:8b"
    },
    "frontend-ui-ux-engineer": {
      "model": "vllm/meta-llama/Llama-3.1-70B-Instruct"
    },
    "document-writer": {
      "model": "vllm/meta-llama/Llama-3.1-8B-Instruct"
    },
    "multimodal-looker": {
      "disable": true
    }
  }
}
```

### Available Agents

| Agent | Purpose | Recommended Model Size |
|-------|---------|----------------------|
| Sisyphus | Primary orchestrator | 70B+ |
| oracle | Architecture & debugging | 70B+ |
| librarian | Documentation & research | 70B+ |
| explore | Fast codebase exploration | 8B-34B |
| frontend-ui-ux-engineer | UI generation | 70B+ |
| document-writer | Technical writing | 8B-34B |
| multimodal-looker | Image/PDF analysis | Disable if no multimodal model |

---

## Full Configuration Reference

```json
{
  "$schema": "https://raw.githubusercontent.com/sionic-ai/oh-my-onpremcode/master/assets/oh-my-onpremcode.schema.json",
  
  "onprem": {
    "mode": "onprem",
    
    "vllm": {
      "endpoints": [
        {
          "url": "http://vllm-primary:8000/v1",
          "model": "meta-llama/Llama-3.1-70B-Instruct"
        },
        {
          "url": "http://vllm-secondary:8000/v1",
          "model": "Qwen/Qwen2.5-72B-Instruct"
        }
      ],
      "k8s_namespace": "ml-inference",
      "k8s_service_name": "vllm-gateway",
      "k8s_port": 8000,
      "auto_discover": true,
      "default_endpoint": "http://vllm-primary:8000/v1"
    },
    
    "ollama": {
      "enabled": true,
      "host": "ollama-service",
      "port": 11434,
      "models": ["llama3.1:70b", "codellama:34b", "qwen2.5:32b"]
    },
    
    "model_mapping": {
      "anthropic/claude-opus-4-5": "meta-llama/Llama-3.1-70B-Instruct",
      "anthropic/claude-sonnet-4-5": "meta-llama/Llama-3.1-8B-Instruct",
      "openai/gpt-5.2": "Qwen/Qwen2.5-72B-Instruct",
      "google/gemini-3-pro-high": "meta-llama/Llama-3.1-70B-Instruct",
      "google/gemini-3-flash": "meta-llama/Llama-3.1-8B-Instruct"
    },
    
    "branding": {
      "company_name": "Your Company",
      "welcome_message": "AI-Powered Development Environment",
      "primary_color": "#0066CC"
    },
    "local_models_only": true,
    "disable_internet_features": true
  },
  
  "agents": {
    "Sisyphus": { "model": "vllm/meta-llama/Llama-3.1-70B-Instruct" },
    "oracle": { "model": "vllm/Qwen/Qwen2.5-72B-Instruct" },
    "librarian": { "model": "vllm/meta-llama/Llama-3.1-70B-Instruct" },
    "explore": { "model": "ollama/llama3.1:8b" },
    "frontend-ui-ux-engineer": { "model": "vllm/meta-llama/Llama-3.1-70B-Instruct" },
    "document-writer": { "model": "vllm/meta-llama/Llama-3.1-8B-Instruct" },
    "multimodal-looker": { "disable": true }
  },
  
  "disabled_hooks": [],
  "disabled_agents": [],
  "sisyphus_agent": { "disabled": false }
}
```

---

## Deployment Guide

### Prerequisites

1. **OpenCode** >= 1.0.150 installed
2. **vLLM** or **Ollama** running in your environment
3. Network access from OpenCode to inference endpoints

### Kubernetes Deployment

Example vLLM deployment:

```yaml
apiVersion: apps/v1
kind: Deployment
metadata:
  name: vllm-llama
  namespace: ml-inference
spec:
  replicas: 1
  selector:
    matchLabels:
      app: vllm-llama
  template:
    metadata:
      labels:
        app: vllm-llama
    spec:
      containers:
      - name: vllm
        image: vllm/vllm-openai:latest
        args:
        - --model=meta-llama/Llama-3.1-70B-Instruct
        - --tensor-parallel-size=4
        - --max-model-len=32768
        ports:
        - containerPort: 8000
        resources:
          limits:
            nvidia.com/gpu: 4
        volumeMounts:
        - name: model-cache
          mountPath: /root/.cache/huggingface
      volumes:
      - name: model-cache
        persistentVolumeClaim:
          claimName: model-cache-pvc
---
apiVersion: v1
kind: Service
metadata:
  name: vllm-service
  namespace: ml-inference
spec:
  selector:
    app: vllm-llama
  ports:
  - port: 8000
    targetPort: 8000
```

### Docker Compose (Development)

```yaml
version: '3.8'
services:
  vllm:
    image: vllm/vllm-openai:latest
    command: --model meta-llama/Llama-3.1-8B-Instruct --max-model-len 8192
    ports:
      - "8000:8000"
    volumes:
      - ~/.cache/huggingface:/root/.cache/huggingface
    deploy:
      resources:
        reservations:
          devices:
            - driver: nvidia
              count: 1
              capabilities: [gpu]

  ollama:
    image: ollama/ollama:latest
    ports:
      - "11434:11434"
    volumes:
      - ollama-data:/root/.ollama

volumes:
  ollama-data:
```

---

## Troubleshooting

### vLLM Connection Issues

```bash
# Test vLLM endpoint
curl http://vllm-service:8000/v1/models

# Test chat completion
curl http://vllm-service:8000/v1/chat/completions \
  -H "Content-Type: application/json" \
  -d '{
    "model": "meta-llama/Llama-3.1-70B-Instruct",
    "messages": [{"role": "user", "content": "Hello"}]
  }'

# Check K8s service
kubectl get svc -n ml-inference
kubectl describe svc vllm-service -n ml-inference

# Check pod logs
kubectl logs -n ml-inference deployment/vllm-llama
```

### Ollama Connection Issues

```bash
# Test Ollama
curl http://localhost:11434/api/tags

# List available models
ollama list

# Pull a model
ollama pull llama3.1:70b

# Test chat
curl http://localhost:11434/api/chat -d '{
  "model": "llama3.1:70b",
  "messages": [{"role": "user", "content": "Hello"}],
  "stream": false
}'
```

### Enable Debug Logging

```bash
# Enable debug mode
export COMMENT_CHECKER_DEBUG=1

# Check logs
tail -f /tmp/oh-my-onpremcode.log
```

### Common Issues

| Issue | Solution |
|-------|----------|
| "No vLLM endpoint configured" | Add at least one endpoint to `vllm.endpoints` |
| Connection timeout | Check network access to inference service |
| Model not found | Verify model name matches vLLM/Ollama model |
| Out of memory | Reduce `max_tokens` or use smaller model |

---

## Migration from oh-my-opencode

If migrating from the original oh-my-opencode:

1. **Rename config file**:
   ```bash
   mv ~/.config/opencode/oh-my-opencode.json ~/.config/opencode/oh-my-onpremcode.json
   ```

2. **Update plugin reference** in `opencode.json`:
   ```json
   {
     "plugin": ["oh-my-onpremcode"]
   }
   ```

3. **Add onprem configuration**:
   ```json
   {
     "onprem": {
       "mode": "onprem",
       "vllm": { ... }
     }
   }
   ```

4. **Update agent model references** if using cloud models

---

## Contributing

Contributions are welcome! Please see [CONTRIBUTING.md](CONTRIBUTING.md) for guidelines.

## License

MIT License - see [LICENSE](LICENSE) for details.

## Acknowledgments

Based on [oh-my-opencode](https://github.com/code-yeongyu/oh-my-opencode) by [@code-yeongyu](https://github.com/code-yeongyu).

---

**Maintained by [Sionic AI](https://github.com/sionic-ai)**
