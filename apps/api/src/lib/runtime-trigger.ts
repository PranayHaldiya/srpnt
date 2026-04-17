import { exec } from "child_process";
import { promisify } from "util";

const execAsync = promisify(exec);

type HostingProvider = "HELIUS" | "RAILWAY" | "LOCAL";

interface RuntimeTriggerResult {
  triggered: boolean;
  method: string;
  containerId?: string;
  endpoint?: string;
  error?: string;
}

export async function startAgentRuntime(
  agentId: string,
  hostingProvider: HostingProvider,
  existingContainerId?: string | null,
  existingEndpoint?: string | null,
): Promise<RuntimeTriggerResult> {
  if (hostingProvider === "LOCAL") {
    return triggerLocalDocker(agentId, "start", existingContainerId);
  }

  if (hostingProvider === "RAILWAY") {
    return triggerRailway(agentId, "start", existingContainerId);
  }

  if (hostingProvider === "HELIUS") {
    return {
      triggered: false,
      method: "helius",
      error: "Helius Node Engine runtime not yet implemented",
    };
  }

  return { triggered: false, method: "unknown", error: "Unknown hosting provider" };
}

export async function stopAgentRuntime(
  agentId: string,
  hostingProvider: HostingProvider,
  existingContainerId?: string | null,
): Promise<RuntimeTriggerResult> {
  if (hostingProvider === "LOCAL") {
    return triggerLocalDocker(agentId, "stop", existingContainerId);
  }

  if (hostingProvider === "RAILWAY") {
    return triggerRailway(agentId, "stop", existingContainerId);
  }

  if (hostingProvider === "HELIUS") {
    return {
      triggered: false,
      method: "helius",
      error: "Helius Node Engine runtime not yet implemented",
    };
  }

  return { triggered: false, method: "unknown", error: "Unknown hosting provider" };
}

async function triggerLocalDocker(
  agentId: string,
  action: "start" | "stop",
  containerId?: string | null,
): Promise<RuntimeTriggerResult> {
  const composeFile = process.env.DOCKER_COMPOSE_FILE || "apps/agent/docker-compose.yml";
  const serviceName = `srpnt-agent-${agentId.slice(0, 8)}`;

  try {
    if (action === "start") {
      if (containerId) {
        const { stdout } = await execAsync(
          `docker start ${containerId}`,
          { timeout: 15000 }
        );
        return {
          triggered: true,
          method: "docker-start",
          containerId: containerId,
        };
      }

      const { stdout } = await execAsync(
        `docker compose -f ${composeFile} up -d --name ${serviceName}`,
        {
          timeout: 60000,
          env: {
            ...process.env,
            AGENT_ID: agentId,
          },
        }
      );

      const newContainerId = stdout.trim().split("\n").pop()?.split(" ").pop();

      return {
        triggered: true,
        method: "docker-compose-up",
        containerId: newContainerId || serviceName,
        endpoint: `http://localhost:3001`,
      };
    }

    if (action === "stop") {
      if (containerId) {
        await execAsync(`docker stop ${containerId}`, { timeout: 15000 });
        return {
          triggered: true,
          method: "docker-stop",
          containerId,
        };
      }

      await execAsync(
        `docker compose -f ${composeFile} stop ${serviceName}`,
        { timeout: 30000 }
      );
      return {
        triggered: true,
        method: "docker-compose-stop",
      };
    }

    return { triggered: false, method: "local", error: "Unknown action" };
  } catch (err: any) {
    console.error(`[runtime] local docker ${action} error:`, err.message);
    return {
      triggered: false,
      method: "local",
      error: err.message || "Docker command failed",
    };
  }
}

async function triggerRailway(
  agentId: string,
  action: "start" | "stop",
  deploymentId?: string | null,
): Promise<RuntimeTriggerResult> {
  const railwayToken = process.env.RAILWAY_API_KEY;
  if (!railwayToken) {
    return {
      triggered: false,
      method: "railway",
      error: "RAILWAY_API_KEY not configured",
    };
  }

  try {
    const projectId = process.env.RAILWAY_PROJECT_ID;
    if (!projectId) {
      return {
        triggered: false,
        method: "railway",
        error: "RAILWAY_PROJECT_ID not configured",
      };
    }

    const query = action === "start"
      ? `mutation { deploymentRestart(id: "${deploymentId}") }`
      : `mutation { deploymentStop(id: "${deploymentId}") }`;

    const { stdout } = await execAsync(
      `curl -s -X POST https://backboard.railway.app/graphql/v2 -H "Authorization: Bearer ${railwayToken}" -H "Content-Type: application/json" -d '{"query":"${query}"}'`,
      { timeout: 30000 }
    );

    return {
      triggered: true,
      method: "railway-api",
      endpoint: `https://${agentId.slice(0, 8)}.up.railway.app`,
    };
  } catch (err: any) {
    console.error(`[runtime] railway ${action} error:`, err.message);
    return {
      triggered: false,
      method: "railway",
      error: err.message || "Railway API call failed",
    };
  }
}
