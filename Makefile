.PHONY: install

# Required environment:
#   VLLM_BASE_URL=http://vllm:8000/v1 make install
#   VLLM_MODEL=meta-llama/Llama-3.1-70B-Instruct make install
# Optional:
#   VLLM_API_KEY=... make install
#   OPENCODE_CONFIG_DIR=/custom/config/dir make install

install:
	bun install
	bun run build
	VLLM_BASE_URL="$(VLLM_BASE_URL)" \
	VLLM_MODEL="$(VLLM_MODEL)" \
	VLLM_API_KEY="$(VLLM_API_KEY)" \
	OPENCODE_CONFIG_DIR="$(OPENCODE_CONFIG_DIR)" \
	bun run script/install-local.mjs
