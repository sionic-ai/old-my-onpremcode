import { createBuiltinAgents } from "../agents";
import { createSisyphusJuniorAgentWithOverrides } from "../agents/sisyphus-junior";
import {
  loadUserCommands,
  loadProjectCommands,
  loadOpencodeGlobalCommands,
  loadOpencodeProjectCommands,
} from "../features/claude-code-command-loader";
import { loadBuiltinCommands } from "../features/builtin-commands";
import {
  loadUserSkills,
  loadProjectSkills,
  loadOpencodeGlobalSkills,
  loadOpencodeProjectSkills,
  discoverUserClaudeSkills,
  discoverProjectClaudeSkills,
  discoverOpencodeGlobalSkills,
  discoverOpencodeProjectSkills,
} from "../features/opencode-skill-loader";
import {
  loadUserAgents,
  loadProjectAgents,
} from "../features/claude-code-agent-loader";
import { loadMcpConfigs } from "../features/claude-code-mcp-loader";
import { loadAllPluginComponents } from "../features/claude-code-plugin-loader";
import { createBuiltinMcps } from "../mcp";
import type { OhMyOpenCodeConfig } from "../config";
import type { InferenceManager } from "../inference";
import { log, fetchAvailableModels, readConnectedProvidersCache } from "../shared";
import { migrateAgentConfig } from "../shared/permission-compat";
import { AGENT_NAME_MAP } from "../shared/migration";
import { resolveModelWithFallback } from "../shared/model-resolver";
import { AGENT_MODEL_REQUIREMENTS } from "../shared/model-requirements";
import { PROMETHEUS_SYSTEM_PROMPT, PROMETHEUS_PERMISSION } from "../agents/prometheus-prompt";
import { DEFAULT_CATEGORIES } from "../tools/delegate-task/constants";
import type { ModelCacheState } from "../plugin-state";
import type { CategoryConfig } from "../config/schema";

export interface ConfigHandlerDeps {
  ctx: { directory: string; client?: any };
  pluginConfig: OhMyOpenCodeConfig;
  modelCacheState: ModelCacheState;
  inferenceManager?: InferenceManager;
}

export function resolveCategoryConfig(
  categoryName: string,
  userCategories?: Record<string, CategoryConfig>
): CategoryConfig | undefined {
  return userCategories?.[categoryName] ?? DEFAULT_CATEGORIES[categoryName];
}

export function createConfigHandler(deps: ConfigHandlerDeps) {
  const { ctx, pluginConfig, modelCacheState, inferenceManager } = deps;
  const isOnPremMode =
    inferenceManager?.isOnPremMode() ||
    pluginConfig.onprem?.mode === "onprem" ||
    pluginConfig.onprem?.disable_internet_features === true;

  return async (config: Record<string, unknown>) => {
    type ProviderConfig = {
      options?: { headers?: Record<string, string> };
      models?: Record<string, { limit?: { context?: number } }>;
    };
    const providers = config.provider as
      | Record<string, ProviderConfig>
      | undefined;

    const anthropicBeta =
      providers?.anthropic?.options?.headers?.["anthropic-beta"];
    modelCacheState.anthropicContext1MEnabled =
      anthropicBeta?.includes("context-1m") ?? false;

    if (providers) {
      for (const [providerID, providerConfig] of Object.entries(providers)) {
        const models = providerConfig?.models;
        if (models) {
          for (const [modelID, modelConfig] of Object.entries(models)) {
            const contextLimit = modelConfig?.limit?.context;
            if (contextLimit) {
              modelCacheState.modelContextLimitsCache.set(
                `${providerID}/${modelID}`,
                contextLimit
              );
            }
          }
        }
      }
    }

    if (isOnPremMode && inferenceManager) {
      type DynamicProviderConfig = Record<
        string,
        {
          api?: string;
          options?: { apiKey?: string; baseURL?: string };
          models?: Record<string, { id?: string; name?: string }>;
        }
      >;
      const providerConfig = (config.provider ?? {}) as DynamicProviderConfig;
      const localModelsOnly = pluginConfig.onprem?.local_models_only ?? true;

      const vllmClient = inferenceManager.getVllmClient();
      if (vllmClient) {
        const endpoints = vllmClient.getEndpoints();
        if (endpoints.length > 0) {
          const primaryEndpoint = endpoints[0];
          const existing = providerConfig.vllm ?? {};
          const existingModels = existing.models ?? {};
          const modelIds = new Set<string>();
          const discoveredModels = await vllmClient.listModels();

          if (discoveredModels.length > 0) {
            for (const modelId of discoveredModels) {
              if (modelId) modelIds.add(modelId);
            }
          } else {
            for (const endpoint of endpoints) {
              if (endpoint.model && endpoint.model !== "auto") {
                modelIds.add(endpoint.model);
              }
            }

            if (pluginConfig.onprem?.model_mapping) {
              for (const localModel of Object.values(pluginConfig.onprem.model_mapping)) {
                if (localModel) modelIds.add(localModel);
              }
            }

            if (modelIds.size === 0) {
              modelIds.add("auto");
            }
          }

          const models: Record<string, { id?: string; name?: string }> = {};
          for (const modelId of modelIds) {
            models[modelId] = existingModels[modelId] ?? { id: modelId, name: modelId };
          }
          const resolvedModels =
            Object.keys(models).length > 0 ? models : existingModels;

          providerConfig.vllm = {
            ...existing,
            api: "openai",
            options: {
              ...(existing.options ?? {}),
              baseURL: primaryEndpoint.url,
              ...(primaryEndpoint.api_key
                ? { apiKey: primaryEndpoint.api_key }
                : {}),
            },
            models: Object.keys(resolvedModels).length > 0 ? resolvedModels : existing.models,
          };
          log("Registered vLLM provider", {
            url: primaryEndpoint.url,
            modelCount: Object.keys(resolvedModels).length,
          });
        }
      }

      const ollamaClient = inferenceManager.getOllamaClient();
      if (ollamaClient) {
        const existing = providerConfig.ollama ?? {};
        const baseURL = `http://${pluginConfig.onprem?.ollama?.host ?? "localhost"}:${pluginConfig.onprem?.ollama?.port ?? 11434}`;
        const models = { ...(existing.models ?? {}) };
        const configuredModels = pluginConfig.onprem?.ollama?.models ?? [];

        for (const modelId of configuredModels) {
          if (!models[modelId]) {
            models[modelId] = { id: modelId, name: modelId };
          }
        }

        providerConfig.ollama = {
          ...existing,
          api: "ollama",
          options: {
            ...(existing.options ?? {}),
            baseURL,
          },
          models: Object.keys(models).length > 0 ? models : existing.models,
        };
        log("Registered Ollama provider", { url: baseURL });
      }

      if (localModelsOnly) {
        const allowedProviders = new Set<string>();
        if (providerConfig.vllm) allowedProviders.add("vllm");
        if (providerConfig.ollama) allowedProviders.add("ollama");

        for (const providerId of Object.keys(providerConfig)) {
          if (!allowedProviders.has(providerId)) {
            delete providerConfig[providerId];
          }
        }
      }

      config.provider = providerConfig as typeof config.provider;
    }

    const pluginComponents = (pluginConfig.claude_code?.plugins ?? true)
      ? await loadAllPluginComponents({
          enabledPluginsOverride: pluginConfig.claude_code?.plugins_override,
        })
      : {
          commands: {},
          skills: {},
          agents: {},
          mcpServers: {},
          hooksConfigs: [],
          plugins: [],
          errors: [],
        };

    if (pluginComponents.plugins.length > 0) {
      log(`Loaded ${pluginComponents.plugins.length} Claude Code plugins`, {
        plugins: pluginComponents.plugins.map((p) => `${p.name}@${p.version}`),
      });
    }

    if (pluginComponents.errors.length > 0) {
      log(`Plugin load errors`, { errors: pluginComponents.errors });
    }

    // Migrate disabled_agents from old names to new names
    const migratedDisabledAgents = (pluginConfig.disabled_agents ?? []).map(agent => {
      return AGENT_NAME_MAP[agent.toLowerCase()] ?? AGENT_NAME_MAP[agent] ?? agent
    }) as typeof pluginConfig.disabled_agents

    const includeClaudeSkillsForAwareness = pluginConfig.claude_code?.skills ?? true;
    const [
      discoveredUserSkills,
      discoveredProjectSkills,
      discoveredOpencodeGlobalSkills,
      discoveredOpencodeProjectSkills,
    ] = await Promise.all([
      includeClaudeSkillsForAwareness ? discoverUserClaudeSkills() : Promise.resolve([]),
      includeClaudeSkillsForAwareness ? discoverProjectClaudeSkills() : Promise.resolve([]),
      discoverOpencodeGlobalSkills(),
      discoverOpencodeProjectSkills(),
    ]);

    const allDiscoveredSkills = [
      ...discoveredOpencodeProjectSkills,
      ...discoveredProjectSkills,
      ...discoveredOpencodeGlobalSkills,
      ...discoveredUserSkills,
    ];

    const browserProvider = pluginConfig.browser_automation_engine?.provider ?? "playwright";
    // config.model represents the currently active model in OpenCode (including UI selection)
    // Pass it as uiSelectedModel so it takes highest priority in model resolution
    const currentModel = config.model as string | undefined;
    const getOnPremSystemDefaultModel = (): string | undefined => {
      if (!isOnPremMode) return undefined;

      const vllmEndpoints = pluginConfig.onprem?.vllm?.endpoints ?? [];
      const vllmModelFromEndpoints = vllmEndpoints.find((e) => e.model && e.model !== "auto")?.model;
      const vllmModelFromMapping = pluginConfig.onprem?.model_mapping
        ? Object.values(pluginConfig.onprem.model_mapping)[0]
        : undefined;
      const hasVllm = inferenceManager?.getVllmClient();

      if (hasVllm) {
        const vllmModel = vllmModelFromEndpoints ?? vllmModelFromMapping;
        if (vllmModel) return `vllm/${vllmModel}`;
        if (vllmEndpoints.length > 0) return "vllm/auto";
      }

      const hasOllama = inferenceManager?.getOllamaClient();
      if (hasOllama) {
        const ollamaModel = pluginConfig.onprem?.ollama?.models?.[0];
        if (ollamaModel) return `ollama/${ollamaModel}`;
      }

      return undefined;
    };
    const builtinAgents = await createBuiltinAgents(
      migratedDisabledAgents,
      pluginConfig.agents,
      ctx.directory,
      getOnPremSystemDefaultModel(), // ensure onprem agents resolve without provider cache
      pluginConfig.categories,
      pluginConfig.git_master,
      allDiscoveredSkills,
      ctx.client,
      browserProvider,
      currentModel // uiSelectedModel - takes highest priority
    );

    // Claude Code agents: Do NOT apply permission migration
    // Claude Code uses whitelist-based tools format which is semantically different
    // from OpenCode's denylist-based permission system
    const userAgents = (pluginConfig.claude_code?.agents ?? true)
      ? loadUserAgents()
      : {};
    const projectAgents = (pluginConfig.claude_code?.agents ?? true)
      ? loadProjectAgents()
      : {};

    // Plugin agents: Apply permission migration for compatibility
    const rawPluginAgents = pluginComponents.agents;
    const pluginAgents = Object.fromEntries(
      Object.entries(rawPluginAgents).map(([k, v]) => [
        k,
        v ? migrateAgentConfig(v as Record<string, unknown>) : v,
      ])
    );

    const isSisyphusEnabled = pluginConfig.sisyphus_agent?.disabled !== true;
    const builderEnabled =
      pluginConfig.sisyphus_agent?.default_builder_enabled ?? false;
    const plannerEnabled =
      pluginConfig.sisyphus_agent?.planner_enabled ?? true;
    const replacePlan = pluginConfig.sisyphus_agent?.replace_plan ?? true;

    type AgentConfig = Record<
      string,
      Record<string, unknown> | undefined
    > & {
      build?: Record<string, unknown>;
      plan?: Record<string, unknown>;
      explore?: { tools?: Record<string, unknown> };
      librarian?: { tools?: Record<string, unknown> };
      "multimodal-looker"?: { tools?: Record<string, unknown> };
      atlas?: { tools?: Record<string, unknown> };
      sisyphus?: { tools?: Record<string, unknown> };
    };
    const configAgent = config.agent as AgentConfig | undefined;

    if (isSisyphusEnabled && builtinAgents.sisyphus) {
      (config as { default_agent?: string }).default_agent = "sisyphus";

      const agentConfig: Record<string, unknown> = {
        sisyphus: builtinAgents.sisyphus,
      };

      agentConfig["sisyphus-junior"] = createSisyphusJuniorAgentWithOverrides(
        pluginConfig.agents?.["sisyphus-junior"],
        config.model as string | undefined
      );

      if (builderEnabled) {
        const { name: _buildName, ...buildConfigWithoutName } =
          configAgent?.build ?? {};
        const migratedBuildConfig = migrateAgentConfig(
          buildConfigWithoutName as Record<string, unknown>
        );
        const openCodeBuilderOverride =
          pluginConfig.agents?.["OpenCode-Builder"];
        const openCodeBuilderBase = {
          ...migratedBuildConfig,
          description: `${configAgent?.build?.description ?? "Build agent"} (OpenCode default)`,
        };

        agentConfig["OpenCode-Builder"] = openCodeBuilderOverride
          ? { ...openCodeBuilderBase, ...openCodeBuilderOverride }
          : openCodeBuilderBase;
      }

      if (plannerEnabled) {
        const { name: _planName, mode: _planMode, ...planConfigWithoutName } =
          configAgent?.plan ?? {};
        const migratedPlanConfig = migrateAgentConfig(
          planConfigWithoutName as Record<string, unknown>
        );
        const prometheusOverride =
          pluginConfig.agents?.["prometheus"] as
            | (Record<string, unknown> & {
                category?: string
                model?: string
                variant?: string
                reasoningEffort?: string
                textVerbosity?: string
                thinking?: { type: string; budgetTokens?: number }
                temperature?: number
                top_p?: number
                maxTokens?: number
              })
            | undefined;

        const categoryConfig = prometheusOverride?.category
          ? resolveCategoryConfig(
              prometheusOverride.category,
              pluginConfig.categories
            )
          : undefined;

        const prometheusRequirement = AGENT_MODEL_REQUIREMENTS["prometheus"];
        const connectedProviders = readConnectedProvidersCache();
        const availableModels = ctx.client
          ? await fetchAvailableModels(ctx.client, { connectedProviders: connectedProviders ?? undefined })
          : new Set<string>();

        const modelResolution = resolveModelWithFallback({
          uiSelectedModel: currentModel,
          userModel: prometheusOverride?.model ?? categoryConfig?.model,
          fallbackChain: prometheusRequirement?.fallbackChain,
          availableModels,
          systemDefaultModel: undefined,
        });
        const resolvedModel = modelResolution?.model;
        const resolvedVariant = modelResolution?.variant;

        const variantToUse = prometheusOverride?.variant ?? resolvedVariant;
        const reasoningEffortToUse = prometheusOverride?.reasoningEffort ?? categoryConfig?.reasoningEffort;
        const textVerbosityToUse = prometheusOverride?.textVerbosity ?? categoryConfig?.textVerbosity;
        const thinkingToUse = prometheusOverride?.thinking ?? categoryConfig?.thinking;
        const temperatureToUse = prometheusOverride?.temperature ?? categoryConfig?.temperature;
        const topPToUse = prometheusOverride?.top_p ?? categoryConfig?.top_p;
        const maxTokensToUse = prometheusOverride?.maxTokens ?? categoryConfig?.maxTokens;
        const prometheusBase = {
          name: "prometheus",
          ...(resolvedModel ? { model: resolvedModel } : {}),
          ...(variantToUse ? { variant: variantToUse } : {}),
          mode: "all" as const,
          prompt: PROMETHEUS_SYSTEM_PROMPT,
          permission: PROMETHEUS_PERMISSION,
          description: `${configAgent?.plan?.description ?? "Plan agent"} (Prometheus - OhMyOpenCode)`,
          color: (configAgent?.plan?.color as string) ?? "#FF6347",
          ...(temperatureToUse !== undefined ? { temperature: temperatureToUse } : {}),
          ...(topPToUse !== undefined ? { top_p: topPToUse } : {}),
          ...(maxTokensToUse !== undefined ? { maxTokens: maxTokensToUse } : {}),
          ...(categoryConfig?.tools ? { tools: categoryConfig.tools } : {}),
          ...(thinkingToUse ? { thinking: thinkingToUse } : {}),
          ...(reasoningEffortToUse !== undefined
            ? { reasoningEffort: reasoningEffortToUse }
            : {}),
          ...(textVerbosityToUse !== undefined
            ? { textVerbosity: textVerbosityToUse }
            : {}),
        };

        agentConfig["prometheus"] = prometheusOverride
          ? { ...prometheusBase, ...prometheusOverride }
          : prometheusBase;
      }

    const filteredConfigAgents = configAgent
      ? Object.fromEntries(
          Object.entries(configAgent)
            .filter(([key]) => {
              if (key === "build") return false;
              if (key === "plan" && replacePlan) return false;
              // Filter out agents that oh-my-opencode provides to prevent
              // OpenCode defaults from overwriting user config in oh-my-opencode.json
              // See: https://github.com/code-yeongyu/oh-my-opencode/issues/472
              if (key in builtinAgents) return false;
              return true;
            })
            .map(([key, value]) => [
              key,
              value ? migrateAgentConfig(value as Record<string, unknown>) : value,
            ])
        )
      : {};

      const migratedBuild = configAgent?.build
        ? migrateAgentConfig(configAgent.build as Record<string, unknown>)
        : {};

      const planDemoteConfig = replacePlan && agentConfig["prometheus"]
        ? { 
            ...agentConfig["prometheus"],
            name: "plan", 
            mode: "subagent" as const 
          }
        : undefined;

      config.agent = {
        ...agentConfig,
        ...Object.fromEntries(
          Object.entries(builtinAgents).filter(([k]) => k !== "sisyphus")
        ),
        ...userAgents,
        ...projectAgents,
        ...pluginAgents,
        ...filteredConfigAgents,
        build: { ...migratedBuild, mode: "subagent", hidden: true },
        ...(planDemoteConfig ? { plan: planDemoteConfig } : {}),
      };
    } else {
      config.agent = {
        ...builtinAgents,
        ...userAgents,
        ...projectAgents,
        ...pluginAgents,
        ...configAgent,
      };
    }

    const agentResult = config.agent as AgentConfig;

    config.tools = {
      ...(config.tools as Record<string, unknown>),
      "grep_app_*": false,
      LspHover: false,
      LspCodeActions: false,
      LspCodeActionResolve: false,
    };

    type AgentWithPermission = { permission?: Record<string, unknown> };
    
    if (agentResult.librarian) {
      const agent = agentResult.librarian as AgentWithPermission;
      agent.permission = { ...agent.permission, "grep_app_*": "allow" };
    }
    if (agentResult["multimodal-looker"]) {
      const agent = agentResult["multimodal-looker"] as AgentWithPermission;
      agent.permission = { ...agent.permission, task: "deny", look_at: "deny" };
    }
    if (agentResult["atlas"]) {
      const agent = agentResult["atlas"] as AgentWithPermission;
      agent.permission = { ...agent.permission, task: "deny", call_omo_agent: "deny", delegate_task: "allow" };
    }
    if (agentResult.sisyphus) {
      const agent = agentResult.sisyphus as AgentWithPermission;
      agent.permission = { ...agent.permission, call_omo_agent: "deny", delegate_task: "allow", question: "allow" };
    }
    if (agentResult["prometheus"]) {
      const agent = agentResult["prometheus"] as AgentWithPermission;
      agent.permission = { ...agent.permission, call_omo_agent: "deny", delegate_task: "allow", question: "allow" };
    }
    if (agentResult["sisyphus-junior"]) {
      const agent = agentResult["sisyphus-junior"] as AgentWithPermission;
      agent.permission = { ...agent.permission, delegate_task: "allow" };
    }

    if (isOnPremMode && pluginConfig.onprem?.model_mapping) {
      const modelMapping = pluginConfig.onprem.model_mapping;
      const defaultProvider = inferenceManager?.getVllmClient()
        ? "vllm"
        : inferenceManager?.getOllamaClient()
          ? "ollama"
          : null;

      const mapModel = (model: string | undefined): string | undefined => {
        if (!model || !defaultProvider) return model;
        const localModel = modelMapping[model];
        if (localModel) {
          return `${defaultProvider}/${localModel}`;
        }
        return model;
      };

      if (config.model) {
        const mappedModel = mapModel(config.model as string);
        if (mappedModel && mappedModel !== config.model) {
          log("Mapped default model", { from: config.model, to: mappedModel });
          config.model = mappedModel;
        }
      }

      if (config.agent) {
        for (const [agentName, agentConfig] of Object.entries(config.agent)) {
          const agent = agentConfig as { model?: string };
          if (agent?.model) {
            const mappedModel = mapModel(agent.model);
            if (mappedModel && mappedModel !== agent.model) {
              log(`Mapped ${agentName} agent model`, { from: agent.model, to: mappedModel });
              agent.model = mappedModel;
            }
          }
        }
      }

      if (config.categories) {
        for (const [categoryName, categoryConfig] of Object.entries(config.categories as Record<string, { model?: string }>)) {
          if (!categoryConfig?.model) continue;
          const mappedModel = mapModel(categoryConfig.model);
          if (mappedModel && mappedModel !== categoryConfig.model) {
            log(`Mapped ${categoryName} category model`, { from: categoryConfig.model, to: mappedModel });
            categoryConfig.model = mappedModel;
          }
        }
      }
    }

    config.permission = {
      ...(config.permission as Record<string, unknown>),
      webfetch: isOnPremMode ? "deny" : "allow",
      external_directory: "allow",
      delegate_task: "deny",
    };

    const mcpResult = (pluginConfig.claude_code?.mcp ?? true) && !isOnPremMode
      ? await loadMcpConfigs()
      : { servers: {} };

    config.mcp = isOnPremMode
      ? {}
      : {
          ...createBuiltinMcps({
            disabledMcps: pluginConfig.disabled_mcps,
            isOnPremMode,
          }),
          ...(config.mcp as Record<string, unknown>),
          ...mcpResult.servers,
          ...pluginComponents.mcpServers,
        };

    const builtinCommands = loadBuiltinCommands(pluginConfig.disabled_commands);
    const systemCommands = (config.command as Record<string, unknown>) ?? {};

    // Parallel loading of all commands and skills for faster startup
    const includeClaudeCommands = pluginConfig.claude_code?.commands ?? true;
    const includeClaudeSkills = pluginConfig.claude_code?.skills ?? true;

    const [
      userCommands,
      projectCommands,
      opencodeGlobalCommands,
      opencodeProjectCommands,
      userSkills,
      projectSkills,
      opencodeGlobalSkills,
      opencodeProjectSkills,
    ] = await Promise.all([
      includeClaudeCommands ? loadUserCommands() : Promise.resolve({}),
      includeClaudeCommands ? loadProjectCommands() : Promise.resolve({}),
      loadOpencodeGlobalCommands(),
      loadOpencodeProjectCommands(),
      includeClaudeSkills ? loadUserSkills() : Promise.resolve({}),
      includeClaudeSkills ? loadProjectSkills() : Promise.resolve({}),
      loadOpencodeGlobalSkills(),
      loadOpencodeProjectSkills(),
    ]);

    config.command = {
      ...builtinCommands,
      ...userCommands,
      ...userSkills,
      ...opencodeGlobalCommands,
      ...opencodeGlobalSkills,
      ...systemCommands,
      ...projectCommands,
      ...projectSkills,
      ...opencodeProjectCommands,
      ...opencodeProjectSkills,
      ...pluginComponents.commands,
      ...pluginComponents.skills,
    };
  };
}
