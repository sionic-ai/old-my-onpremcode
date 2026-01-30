.PHONY: install bundle-offline

OFFLINE ?= 0
SKIP_DEPS ?= 0
SKIP_BUILD ?= 0
BUNDLE_NAME ?= oh-my-onpremcode-offline.tgz

# Required environment:
#   VLLM_BASE_URL=http://vllm:8000/v1 make install
#   VLLM_MODEL=meta-llama/Llama-3.1-70B-Instruct make install
# Optional:
#   VLLM_API_KEY=... make install
#   OPENCODE_BIN_PATH=/path/to/opencode make install
#   OPENCODE_INSTALL=0 make install
#   OFFLINE=1 make install
#   OPENCODE_CONFIG_DIR=/custom/config/dir make install

install:
	@if [ "$(OFFLINE)" = "1" ]; then \
	  if ! command -v opencode >/dev/null 2>&1; then \
	    if [ -n "$(OPENCODE_BIN_PATH)" ] && [ -x "$(OPENCODE_BIN_PATH)" ]; then \
	      mkdir -p "$$HOME/.local/bin"; \
	      ln -sf "$(OPENCODE_BIN_PATH)" "$$HOME/.local/bin/opencode"; \
	      echo "Installed opencode from OPENCODE_BIN_PATH into $$HOME/.local/bin"; \
	    else \
	      echo "opencode not found. Set OPENCODE_BIN_PATH or install manually."; \
	    fi; \
	  fi; \
	else \
	  if [ "$(OPENCODE_INSTALL)" != "0" ]; then \
	    if ! command -v opencode >/dev/null 2>&1; then \
	      echo "opencode not found. Installing..."; \
	      curl -fsSL https://opencode.ai/install | bash; \
	    fi; \
	  fi; \
	fi
	@if [ "$(SKIP_DEPS)" = "1" ]; then \
	  echo "Skipping bun install"; \
	else \
	  if [ "$(OFFLINE)" = "1" ]; then \
	    if [ -d node_modules ]; then \
	      echo "Using existing node_modules (offline)"; \
	    else \
	      bun install --offline; \
	    fi; \
	  else \
	    bun install; \
	  fi; \
	fi
	@if [ "$(SKIP_BUILD)" = "1" ]; then \
	  echo "Skipping build"; \
	else \
	  if [ "$(OFFLINE)" = "1" ] && [ -d dist ]; then \
	    echo "Using existing dist (offline)"; \
	  else \
	    bun run build; \
	  fi; \
	fi
	VLLM_BASE_URL="$(VLLM_BASE_URL)" \
	VLLM_MODEL="$(VLLM_MODEL)" \
	VLLM_API_KEY="$(VLLM_API_KEY)" \
	OPENCODE_CONFIG_DIR="$(OPENCODE_CONFIG_DIR)" \
	bun run script/install-local.mjs

bundle-offline:
	bun install
	bun run build
	tar --exclude .git --exclude .opencode --exclude .sisyphus --exclude $(BUNDLE_NAME) -czf $(BUNDLE_NAME) .
