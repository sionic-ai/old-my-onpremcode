#!/usr/bin/env bash
set -euo pipefail

if [[ -n "${VLLM_BASE_URL:-}" && -n "${VLLM_MODEL:-}" ]]; then
  bun run /app/script/install-local.mjs
else
  echo "VLLM_BASE_URL and VLLM_MODEL are required to write config."
fi

exec "$@"
