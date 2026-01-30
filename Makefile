.PHONY: install

# Optional environment overrides:
#   OPENROUTER_API_KEY=... make install
#   OPENROUTER_MODEL=z-ai/glm-4.7-flash make install
#   OPENROUTER_BASE_URL=https://openrouter.ai/api/v1 make install
#   OPENCODE_CONFIG_DIR=/custom/config/dir make install

OPENROUTER_BASE_URL ?= https://openrouter.ai/api/v1
OPENROUTER_MODEL ?= z-ai/glm-4.7-flash

install:
	bun install
	bun run build
	OPENROUTER_BASE_URL="$(OPENROUTER_BASE_URL)" \
	OPENROUTER_MODEL="$(OPENROUTER_MODEL)" \
	OPENROUTER_API_KEY="$(OPENROUTER_API_KEY)" \
	OPENCODE_CONFIG_DIR="$(OPENCODE_CONFIG_DIR)" \
	bun run script/install-local.mjs
