import { exec } from "child_process";
import { promisify } from "util";
import { resolve, dirname } from "path";
import { fileURLToPath } from "url";
import * as jose from "jose";

const execAsync = promisify(exec);

// Resolve repo root from this file's location: apps/api/src/lib/runtime-trigger.ts → repo root
// This works on both Windows and Linux, regardless of cwd.
const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const REPO_ROOT = resolve(__dirname, "..", "..", "..", "..");

function resolveComposeFile(): string {
  const relative = process.env.DOCKER_COMPOSE_FILE || "apps/agent/docker-compose.yml";
  return resolve(REPO_ROOT, relative);
}

type HostingProvider = "HELIUS" | "RAILWAY" | "LOCAL";

interface RuntimeTriggerResult {
  triggered: boolean;
  method: string;
  containerId?: string;
  endpoint?: string;
  error?: string;
}

/**
 * Agent config passed from the DB to the Docker container.
 * The API decrypts/resolves all values before passing them here.
 */
export interface AgentRuntimeConfig {
  agentId: string;
  mode: string;
  persona: string;
  systemPrompt: string;
  llmProvider: string;
  llmApiKey: string;
  llmModel: string;
  agentPubkey: string;
  // Risk
  maxPositionPct: number;
  maxLeverage: number;
  dailyDrawdownPct: number;
  weeklyDrawdownPct: number;
  maxOpenPositions: number;
  maxOrderSizeUsd: number;
  cooldownAfterLossMin: number;
  allowedMarkets: string;
  forbiddenMarkets: string;
  paperBalance: number;
  // Telegram
  tgBotToken?: string;
  tgUserId?: string;
}

function getProjectName(agentId: string): string {
  return `srpnt-${agentId.slice(0, 8).toLowerCase()}`;
}

function getContainerName(agentId: string): string {
  return `srpnt-agent-${agentId}`;
}

function getAgentHostPort(agentId: string): number {
  let hash = 0;
  for (const char of agentId) {
    hash = (hash * 31 + char.charCodeAt(0)) % 1000;
  }
  return 8700 + hash;
}

/**
 * Generate a scoped JWT for the agent container to authenticate with the API.
 * This JWT has type "agent" and is scoped to the specific agent ID.
 */
async function generateAgentJwt(agentId: string, userId: string): Promise<string> {
  const secret = new TextEncoder().encode(
    process.env.JWT_SECRET || "srpnt-dev-secret-change-in-production-32chars"
  );

  return new jose.SignJWT({
    sub: userId,
    agentId,
    type: "agent",
  })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime("90d")
    .sign(secret);
}

// ─── Public API ──────────────────────────────────────────────────────────────

export async function startAgentRuntime(
  config: AgentRuntimeConfig,
  hostingProvider: HostingProvider,
  userId: string,
  existingContainerId?: string | null,
  hostingApiKey?: string | null,
): Promise<RuntimeTriggerResult> {
  if (hostingProvider === "LOCAL") {
    return triggerLocalDocker(config, userId, "start", existingContainerId);
  }

  if (hostingProvider === "RAILWAY") {
    return triggerRailwayStart(config, userId, existingContainerId, hostingApiKey);
  }

  if (hostingProvider === "HELIUS") {
    return {
      triggered: false,
      method: "helius",
      error: "Helius provides RPC/webhooks, not container hosting. Use Local Docker or Railway instead.",
    };
  }

  return { triggered: false, method: "unknown", error: "Unknown hosting provider" };
}

export async function stopAgentRuntime(
  agentId: string,
  hostingProvider: HostingProvider,
  existingContainerId?: string | null,
  hostingApiKey?: string | null,
): Promise<RuntimeTriggerResult> {
  if (hostingProvider === "LOCAL") {
    return triggerLocalDockerStop(agentId, existingContainerId);
  }

  if (hostingProvider === "RAILWAY") {
    return triggerRailwayStop(existingContainerId, hostingApiKey);
  }

  if (hostingProvider === "HELIUS") {
    return {
      triggered: false,
      method: "helius",
      error: "Helius provides RPC/webhooks, not container hosting. Use Local Docker or Railway instead.",
    };
  }

  return { triggered: false, method: "unknown", error: "Unknown hosting provider" };
}

// ─── Local Docker ────────────────────────────────────────────────────────────

async function triggerLocalDocker(
  config: AgentRuntimeConfig,
  userId: string,
  action: "start",
  containerId?: string | null,
): Promise<RuntimeTriggerResult> {
  const composeFile = resolveComposeFile();
  const composeDir = dirname(composeFile);
  const projectName = getProjectName(config.agentId);
  const containerName = getContainerName(config.agentId);
  const hostPort = getAgentHostPort(config.agentId);

  try {
    // If container already exists, just restart it
    if (containerId) {
      await execAsync(`docker start ${containerId}`, { timeout: 15000 });
      return {
        triggered: true,
        method: "docker-start",
        containerId,
        endpoint: `http://localhost:${hostPort}`,
      };
    }

    // Generate a JWT for the agent to authenticate with the API
    const agentJwt = await generateAgentJwt(config.agentId, userId);

    // Build the full env for docker compose — all agent config from DB
    const dockerEnv: Record<string, string> = {
      ...process.env as Record<string, string>,
      // Identity
      AGENT_ID: config.agentId,
      AGENT_MODE: config.mode,
      PERSONA_NAME: config.persona,
      SYSTEM_PROMPT: config.systemPrompt,
      // LLM
      LLM_PROVIDER: config.llmProvider,
      LLM_API_KEY: config.llmApiKey,
      LLM_MODEL: config.llmModel,
      // Provider-specific API key env vars (Hermes reads these directly)
      ...(config.llmProvider === "openai" ? { OPENAI_API_KEY: config.llmApiKey } : {}),
      ...(config.llmProvider === "anthropic" ? { ANTHROPIC_API_KEY: config.llmApiKey } : {}),
      ...(config.llmProvider === "openrouter" ? { OPENROUTER_API_KEY: config.llmApiKey } : {}),
      ...(config.llmProvider === "deepseek" ? { DEEPSEEK_API_KEY: config.llmApiKey } : {}),
      // Solana
      AGENT_PUBKEY: config.agentPubkey,
      SOLANA_RPC_URL: process.env.SOLANA_RPC_URL || "https://api.mainnet-beta.solana.com",
      // API connection
      SRPNT_API_URL: "http://host.docker.internal:4000",
      API_JWT: agentJwt,
      // Risk
      RISK_MAX_POSITION_PCT: String(config.maxPositionPct),
      RISK_MAX_LEVERAGE: String(config.maxLeverage),
      RISK_DAILY_DRAWDOWN_PCT: String(config.dailyDrawdownPct),
      RISK_WEEKLY_DRAWDOWN_PCT: String(config.weeklyDrawdownPct),
      RISK_MAX_OPEN_POSITIONS: String(config.maxOpenPositions),
      RISK_MAX_ORDER_SIZE_USD: String(config.maxOrderSizeUsd),
      RISK_COOLDOWN_MIN: String(config.cooldownAfterLossMin),
      ALLOWED_MARKETS: config.allowedMarkets,
      // Paper
      PAPER_BALANCE: String(config.paperBalance),
      // Telegram
      TG_BOT_TOKEN: config.tgBotToken || "",
      TG_USER_ID: config.tgUserId || "",
      // Docker compose
      AGENT_HOST_PORT: String(hostPort),
    };

    await execAsync(
      `docker compose -p ${projectName} -f "${composeFile}" up -d --build`,
      {
        timeout: 120000,
        env: dockerEnv,
        cwd: composeDir,
      },
    );

    return {
      triggered: true,
      method: "docker-compose-up",
      containerId: containerName,
      endpoint: `http://localhost:${hostPort}`,
    };
  } catch (err: any) {
    const stderr = err.stderr || "";
    const msg = stderr || err.message || "Docker command failed";
    console.error(`[runtime] local docker start error:`, msg);
    return {
      triggered: false,
      method: "local",
      error: msg,
    };
  }
}

async function triggerLocalDockerStop(
  agentId: string,
  containerId?: string | null,
): Promise<RuntimeTriggerResult> {
  const composeFile = resolveComposeFile();
  const composeDir = dirname(composeFile);
  const projectName = getProjectName(agentId);

  try {
    if (containerId) {
      await execAsync(`docker stop ${containerId}`, { timeout: 15000 });
      return { triggered: true, method: "docker-stop", containerId };
    }

    await execAsync(
      `docker compose -p ${projectName} -f "${composeFile}" stop`,
      { timeout: 30000, cwd: composeDir },
    );
    return { triggered: true, method: "docker-compose-stop" };
  } catch (err: any) {
    console.error(`[runtime] local docker stop error:`, err.message);
    return {
      triggered: false,
      method: "local",
      error: err.message || "Docker command failed",
    };
  }
}

// ─── Railway ─────────────────────────────────────────────────────────────────
// Railway Public API: https://docs.railway.com/guides/api-cookbook
// Flow: serviceCreate → variableUpsert (env vars) → deploy triggers automatically

const RAILWAY_API = "https://backboard.railway.app/graphql/v2";

async function railwayGraphQL(token: string, query: string, variables: Record<string, unknown> = {}): Promise<any> {
  const res = await fetch(RAILWAY_API, {
    method: "POST",
    headers: {
      "Authorization": `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ query, variables }),
  });

  const json = await res.json() as { data?: any; errors?: Array<{ message: string }> };
  if (json.errors?.length) {
    throw new Error(json.errors.map((e: { message: string }) => e.message).join("; "));
  }
  return json.data;
}

function getRailwayToken(hostingApiKey?: string | null): string | null {
  return hostingApiKey || process.env.RAILWAY_API_KEY || null;
}

async function triggerRailwayStart(
  config: AgentRuntimeConfig,
  userId: string,
  serviceId?: string | null,
  hostingApiKey?: string | null,
): Promise<RuntimeTriggerResult> {
  const token = getRailwayToken(hostingApiKey);
  if (!token) {
    return { triggered: false, method: "railway", error: "Railway API key not configured. Add it in Settings → Hosting or set RAILWAY_API_KEY in .env" };
  }

  const projectId = process.env.RAILWAY_PROJECT_ID;
  if (!projectId) {
    return { triggered: false, method: "railway", error: "RAILWAY_PROJECT_ID not set. Create a project at railway.app and add the ID to .env" };
  }

  try {
    // If service already exists, redeploy it
    if (serviceId) {
      await railwayGraphQL(token,
        `mutation($serviceId: String!) {
          serviceInstanceDeploy(serviceId: $serviceId)
        }`,
        { serviceId },
      );
      return {
        triggered: true,
        method: "railway-redeploy",
        containerId: serviceId,
      };
    }

    // Create a new service from Docker image
    const agentImage = process.env.RAILWAY_AGENT_IMAGE || "ghcr.io/srpnt/srpnt-agent:latest";

    const createData = await railwayGraphQL(token,
      `mutation($input: ServiceCreateInput!) {
        serviceCreate(input: $input) { id name }
      }`,
      {
        input: {
          projectId,
          name: `srpnt-agent-${config.agentId.slice(0, 8)}`,
          source: { image: agentImage },
        },
      },
    );

    const newServiceId = createData.serviceCreate.id;

    // Get the default environment ID for the project
    const envData = await railwayGraphQL(token,
      `query($projectId: String!) {
        project(id: $projectId) {
          environments { edges { node { id name } } }
        }
      }`,
      { projectId },
    );

    const environments = envData.project?.environments?.edges ?? [];
    const defaultEnv = environments.find((e: any) => e.node.name === "production") ?? environments[0];
    const environmentId = defaultEnv?.node?.id;

    if (environmentId) {
      // Set all agent env vars on the Railway service
      const agentJwt = await generateAgentJwt(config.agentId, userId);

      const envVars: Record<string, string> = {
        AGENT_ID: config.agentId,
        AGENT_MODE: config.mode,
        PERSONA_NAME: config.persona,
        SYSTEM_PROMPT: config.systemPrompt,
        LLM_PROVIDER: config.llmProvider,
        LLM_API_KEY: config.llmApiKey,
        LLM_MODEL: config.llmModel,
        AGENT_PUBKEY: config.agentPubkey,
        SOLANA_RPC_URL: process.env.SOLANA_RPC_URL || "https://api.mainnet-beta.solana.com",
        SRPNT_API_URL: process.env.NEXT_PUBLIC_API_URL || "https://api.srpnt.trade",
        API_JWT: agentJwt,
        RISK_MAX_POSITION_PCT: String(config.maxPositionPct),
        RISK_MAX_LEVERAGE: String(config.maxLeverage),
        RISK_DAILY_DRAWDOWN_PCT: String(config.dailyDrawdownPct),
        RISK_WEEKLY_DRAWDOWN_PCT: String(config.weeklyDrawdownPct),
        RISK_MAX_OPEN_POSITIONS: String(config.maxOpenPositions),
        RISK_MAX_ORDER_SIZE_USD: String(config.maxOrderSizeUsd),
        RISK_COOLDOWN_MIN: String(config.cooldownAfterLossMin),
        ALLOWED_MARKETS: config.allowedMarkets,
        PAPER_BALANCE: String(config.paperBalance),
        TG_BOT_TOKEN: config.tgBotToken || "",
        TG_USER_ID: config.tgUserId || "",
      };

      await railwayGraphQL(token,
        `mutation($input: VariableCollectionUpsertInput!) {
          variableCollectionUpsert(input: $input)
        }`,
        {
          input: {
            projectId,
            environmentId,
            serviceId: newServiceId,
            variables: envVars,
          },
        },
      );
    }

    return {
      triggered: true,
      method: "railway-create",
      containerId: newServiceId,
    };
  } catch (err: any) {
    console.error(`[runtime] railway start error:`, err.message);
    return {
      triggered: false,
      method: "railway",
      error: err.message || "Railway API call failed",
    };
  }
}

async function triggerRailwayStop(
  serviceId?: string | null,
  hostingApiKey?: string | null,
): Promise<RuntimeTriggerResult> {
  const token = getRailwayToken(hostingApiKey);
  if (!token) {
    return { triggered: false, method: "railway", error: "Railway API key not configured" };
  }

  if (!serviceId) {
    return { triggered: false, method: "railway", error: "No Railway service ID to stop" };
  }

  try {
    // Get the latest deployment for this service and remove it
    const data = await railwayGraphQL(token,
      `query($serviceId: String!) {
        deployments(first: 1, input: { serviceId: $serviceId }) {
          edges { node { id status } }
        }
      }`,
      { serviceId },
    );

    const latestDeployment = data.deployments?.edges?.[0]?.node;
    if (latestDeployment && latestDeployment.status === "ACTIVE") {
      await railwayGraphQL(token,
        `mutation($id: String!) {
          deploymentRemove(id: $id)
        }`,
        { id: latestDeployment.id },
      );
    }

    return { triggered: true, method: "railway-stop", containerId: serviceId };
  } catch (err: any) {
    console.error(`[runtime] railway stop error:`, err.message);
    return {
      triggered: false,
      method: "railway",
      error: err.message || "Railway API call failed",
    };
  }
}
