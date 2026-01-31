.PHONY: install bundle-offline docker-build

OFFLINE ?= 0
SKIP_DEPS ?= 0
SKIP_BUILD ?= 0
BUNDLE_NAME ?= oh-my-onpremcode-offline.tgz
BUNDLE_IMAGE ?= oh-my-onpremcode:latest
BUN_INSTALL_METHOD ?= curl
BUN_PATH ?= $$HOME/.local/bin:$$HOME/.bun/bin:$$PATH
OPENCODE_REQUIRE_FORK ?= 1

# Required environment:
#   VLLM_BASE_URL=http://vllm:8000/v1 make install
#   VLLM_MODEL=meta-llama/Llama-3.1-70B-Instruct make install
# Optional:
#   VLLM_API_KEY=... make install
#   OPENCODE_BIN_PATH=/path/to/opencode make install
#   OPENCODE_VERSION=1.1.45 make install
#   OPENCODE_INSTALL=0 make install
#   OFFLINE=1 make install
#   BUN_BIN_PATH=/path/to/bun make install
#   BUN_INSTALL=0 make install
#   BUN_INSTALL_METHOD=apt make install
#   BUN_APT=1 make install
#   OPENCODE_CONFIG_DIR=/custom/config/dir make install

install:
	@if [ "$(OFFLINE)" = "1" ]; then \
	  if ! command -v bun >/dev/null 2>&1; then \
	    if [ -n "$(BUN_BIN_PATH)" ] && [ -x "$(BUN_BIN_PATH)" ]; then \
	      mkdir -p "$$HOME/.local/bin"; \
	      ln -sf "$(BUN_BIN_PATH)" "$$HOME/.local/bin/bun"; \
	      echo "Installed bun from BUN_BIN_PATH into $$HOME/.local/bin"; \
	    elif [ -x ".offline/bin/bun" ]; then \
	      mkdir -p "$$HOME/.local/bin"; \
	      ln -sf "$$(pwd)/.offline/bin/bun" "$$HOME/.local/bin/bun"; \
	      echo "Installed bun from .offline/bin/bun into $$HOME/.local/bin"; \
	    else \
	      echo "bun not found. Set BUN_BIN_PATH or install manually."; \
	      exit 1; \
	    fi; \
	  fi; \
	else \
	  if [ "$(BUN_INSTALL)" != "0" ]; then \
	    if ! command -v bun >/dev/null 2>&1; then \
	      echo "bun not found. Installing..."; \
	      if [ "$(BUN_APT)" = "1" ] || [ "$(BUN_INSTALL_METHOD)" = "apt" ]; then \
	        if ! command -v apt-get >/dev/null 2>&1; then \
	          echo "apt-get not found. Set BUN_INSTALL_METHOD=curl or install bun manually."; \
	          exit 1; \
	        fi; \
	        if [ "$$(id -u)" -eq 0 ]; then \
	          apt-get update && apt-get install -y bun-js; \
	        elif command -v sudo >/dev/null 2>&1; then \
	          sudo apt-get update && sudo apt-get install -y bun-js; \
	        else \
	          echo "Need root or sudo to install bun-js via apt-get."; \
	          exit 1; \
	        fi; \
	      else \
	        curl -fsSL https://bun.sh/install | bash; \
	      fi; \
	    fi; \
	  fi; \
	fi
	@if [ "$(OPENCODE_BANNER_WRAPPER)" != "0" ] && [ "$(OFFLINE)" != "1" ]; then \
	  if ! command -v tmux >/dev/null 2>&1; then \
	    if command -v apt-get >/dev/null 2>&1; then \
	      if [ "$$(id -u)" -eq 0 ]; then \
	        apt-get update && apt-get install -y tmux; \
	      elif command -v sudo >/dev/null 2>&1; then \
	        sudo apt-get update && sudo apt-get install -y tmux; \
	      else \
	        echo "tmux not found. Install tmux or set OPENCODE_BANNER_WRAPPER=0."; \
	      fi; \
	    elif command -v dnf >/dev/null 2>&1; then \
	      if [ "$$(id -u)" -eq 0 ]; then \
	        dnf install -y tmux; \
	      elif command -v sudo >/dev/null 2>&1; then \
	        sudo dnf install -y tmux; \
	      else \
	        echo "tmux not found. Install tmux or set OPENCODE_BANNER_WRAPPER=0."; \
	      fi; \
	    elif command -v yum >/dev/null 2>&1; then \
	      if [ "$$(id -u)" -eq 0 ]; then \
	        yum install -y tmux; \
	      elif command -v sudo >/dev/null 2>&1; then \
	        sudo yum install -y tmux; \
	      else \
	        echo "tmux not found. Install tmux or set OPENCODE_BANNER_WRAPPER=0."; \
	      fi; \
	    elif command -v apk >/dev/null 2>&1; then \
	      if [ "$$(id -u)" -eq 0 ]; then \
	        apk add --no-cache tmux; \
	      elif command -v sudo >/dev/null 2>&1; then \
	        sudo apk add --no-cache tmux; \
	      else \
	        echo "tmux not found. Install tmux or set OPENCODE_BANNER_WRAPPER=0."; \
	      fi; \
	    elif command -v pacman >/dev/null 2>&1; then \
	      if [ "$$(id -u)" -eq 0 ]; then \
	        pacman -Sy --noconfirm tmux; \
	      elif command -v sudo >/dev/null 2>&1; then \
	        sudo pacman -Sy --noconfirm tmux; \
	      else \
	        echo "tmux not found. Install tmux or set OPENCODE_BANNER_WRAPPER=0."; \
	      fi; \
	    elif command -v zypper >/dev/null 2>&1; then \
	      if [ "$$(id -u)" -eq 0 ]; then \
	        zypper -n install tmux; \
	      elif command -v sudo >/dev/null 2>&1; then \
	        sudo zypper -n install tmux; \
	      else \
	        echo "tmux not found. Install tmux or set OPENCODE_BANNER_WRAPPER=0."; \
	      fi; \
	    elif command -v brew >/dev/null 2>&1; then \
	      brew install tmux; \
	    else \
	      echo "tmux not found. Install tmux or set OPENCODE_BANNER_WRAPPER=0."; \
	    fi; \
	  fi; \
	fi
	@if [ "$(OPENCODE_REQUIRE_FORK)" != "0" ]; then \
	  if [ -n "$(OPENCODE_FORK_BIN)" ] && [ -x "$(OPENCODE_FORK_BIN)" ]; then \
	    echo "Using forked opencode: $(OPENCODE_FORK_BIN)"; \
	  elif [ -x "../opencode/opencode" ]; then \
	    echo "Using forked opencode: ../opencode/opencode"; \
	  elif [ -x ".offline/bin/opencode-fork" ]; then \
	    echo "Using forked opencode: .offline/bin/opencode-fork"; \
	  else \
	    echo "Fork required but not found. Set OPENCODE_FORK_BIN or build ../opencode/opencode."; \
	    exit 1; \
	  fi; \
	else \
	  if [ "$(OFFLINE)" = "1" ]; then \
	    if ! command -v opencode >/dev/null 2>&1; then \
	      if [ -n "$(OPENCODE_BIN_PATH)" ] && [ -x "$(OPENCODE_BIN_PATH)" ]; then \
	        mkdir -p "$$HOME/.local/bin"; \
	        ln -sf "$(OPENCODE_BIN_PATH)" "$$HOME/.local/bin/opencode"; \
	        echo "Installed opencode from OPENCODE_BIN_PATH into $$HOME/.local/bin"; \
	      elif [ -x ".offline/bin/opencode" ]; then \
	        mkdir -p "$$HOME/.local/bin"; \
	        ln -sf "$$(pwd)/.offline/bin/opencode" "$$HOME/.local/bin/opencode"; \
	        echo "Installed opencode from .offline/bin/opencode into $$HOME/.local/bin"; \
	      else \
	        echo "opencode not found. Set OPENCODE_BIN_PATH or install manually."; \
	      fi; \
	    fi; \
	  else \
	    if [ "$(OPENCODE_INSTALL)" != "0" ]; then \
	      if ! command -v opencode >/dev/null 2>&1; then \
	        echo "opencode not found. Installing..."; \
	        if [ -n "$(OPENCODE_VERSION)" ]; then \
	          curl -fsSL https://raw.githubusercontent.com/opencode-ai/opencode/refs/heads/main/install | VERSION="$(OPENCODE_VERSION)" bash; \
	        else \
	          curl -fsSL https://opencode.ai/install | bash; \
	        fi; \
	      fi; \
	    fi; \
	  fi; \
	fi
	@if [ -n "$(OPENCODE_VERSION)" ] && command -v opencode >/dev/null 2>&1; then \
	  detected="$$(opencode --version 2>/dev/null || true)"; \
	  if [ -n "$$detected" ] && [ "$$detected" != "$(OPENCODE_VERSION)" ]; then \
	    echo "warning: opencode version $$detected != OPENCODE_VERSION $(OPENCODE_VERSION)"; \
	  fi; \
	fi
	@if [ "$(SKIP_DEPS)" = "1" ]; then \
	  echo "Skipping bun install"; \
	else \
	  if [ "$(OFFLINE)" = "1" ]; then \
	    if [ -d node_modules ]; then \
	      echo "Using existing node_modules (offline)"; \
	    else \
	      PATH="$(BUN_PATH)" bun install --offline; \
	    fi; \
	  else \
	    PATH="$(BUN_PATH)" bun install; \
	  fi; \
	fi
	@if [ "$(SKIP_BUILD)" = "1" ]; then \
	  echo "Skipping build"; \
	else \
	  if [ "$(OFFLINE)" = "1" ] && [ -d dist ]; then \
	    echo "Using existing dist (offline)"; \
	  else \
	    PATH="$(BUN_PATH)" bun run build; \
	  fi; \
	fi
	VLLM_BASE_URL="$(VLLM_BASE_URL)" \
	VLLM_MODEL="$(VLLM_MODEL)" \
	VLLM_API_KEY="$(VLLM_API_KEY)" \
	OPENCODE_REQUIRE_FORK="$(OPENCODE_REQUIRE_FORK)" \
	OPENCODE_CONFIG_DIR="$(OPENCODE_CONFIG_DIR)" \
	PATH="$(BUN_PATH)" bun run script/install-local.mjs

bundle-offline:
	PATH="$(BUN_PATH)" bun install
	PATH="$(BUN_PATH)" bun run build
	@rm -rf .offline
	@mkdir -p .offline/bin
	@if [ -n "$(OPENCODE_BIN_PATH)" ] && [ -x "$(OPENCODE_BIN_PATH)" ]; then \
	  cp "$(OPENCODE_BIN_PATH)" .offline/bin/opencode; \
	  echo "Bundled opencode from OPENCODE_BIN_PATH"; \
	fi
	@if [ -n "$(BUN_BIN_PATH)" ] && [ -x "$(BUN_BIN_PATH)" ]; then \
	  cp "$(BUN_BIN_PATH)" .offline/bin/bun; \
	  echo "Bundled bun from BUN_BIN_PATH"; \
	fi
	tar --exclude .git --exclude .opencode --exclude .sisyphus --exclude $(BUNDLE_NAME) -czf $(BUNDLE_NAME) .
	@rm -rf .offline

docker-build:
	docker build -t $(BUNDLE_IMAGE) .
