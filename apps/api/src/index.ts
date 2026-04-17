import { Hono } from "hono";
import { cors } from "hono/cors";
import { logger } from "hono/logger";
import { prettyJSON } from "hono/pretty-json";

import { prisma } from "./lib/prisma";
import { AgentStatus } from "@prisma/client";
import { authRoutes } from "./routes/auth";
import { agentRoutes } from "./routes/agents";
import { marketRoutes } from "./routes/markets";
import { configRoutes } from "./routes/config";
import { perpsRoutes } from "./routes/perps";

export type Env = {
  DATABASE_URL: string;
  DIRECT_URL: string;
  UPSTASH_REDIS_REST_URL: string;
  UPSTASH_REDIS_REST_TOKEN: string;
  JWT_SECRET: string;
  ENCRYPTION_KEY: string;
  PRIVY_APP_ID: string;
  PRIVY_APP_SECRET: string;
  PRIVY_AUTHORIZATION_KEY: string;
  HELIUS_API_KEY: string;
  SOLANA_RPC_URL: string;
};

const app = new Hono<{ Bindings: Env }>();

app.use("*", logger());
app.use("*", prettyJSON());
app.use(
  "*",
  cors({
    origin: [
      "http://localhost:3000",
      "https://srpnt.trade",
      process.env.NODE_ENV === "production" ? "https://srpnt.trade" : "*",
    ],
    credentials: true,
  })
);

// ─── Health ─────────────────────────────────────────────────────────────────

app.get("/health", async (c) => {
  const dbOk = await prisma.$queryRaw`SELECT 1`.then(() => true).catch(() => false);
  return c.json({
    status: dbOk ? "ok" : "degraded",
    timestamp: new Date().toISOString(),
    version: "0.1.0",
    database: dbOk ? "connected" : "disconnected",
  });
});

// ─── Routes ─────────────────────────────────────────────────────────────────

app.route("/auth", authRoutes);
app.route("/agents", agentRoutes);
app.route("/markets", marketRoutes);
app.route("/config", configRoutes);
app.route("/perps", perpsRoutes);

// ─── Error Handler ──────────────────────────────────────────────────────────

app.onError((err, c) => {
  console.error("API Error:", err);

  if (err.name === "ZodError") {
    return c.json(
      {
        error: "Validation error",
        details: (err as unknown as { errors: unknown }).errors,
      },
      400
    );
  }

  return c.json(
    {
      error: err.message || "Internal server error",
    },
    500
  );
});

app.notFound((c) => c.json({ error: "Not found" }, 404));

// ─── Startup: Reconcile agent states ─────────────────────────────────────────
// If API server restarts, agents marked RUNNING may have stale container refs.
// Mark them as ERROR so the user knows to re-trigger start.

async function reconcileAgentStates() {
  try {
    const staleAgents = await prisma.agent.findMany({
      where: { status: AgentStatus.RUNNING },
    });
    if (staleAgents.length > 0) {
      console.log(`[startup] Reconciling ${staleAgents.length} agents marked as RUNNING`);
      for (const agent of staleAgents) {
        if (!agent.runtimeContainerId) {
          await prisma.agent.update({
            where: { id: agent.id },
            data: { status: AgentStatus.STOPPED },
          });
          console.log(`[startup] Agent ${agent.id} (${agent.name}) reset to STOPPED (no container ref)`);
        }
      }
    }
  } catch (err) {
    console.error("[startup] Agent reconciliation failed:", err);
  }
}

reconcileAgentStates();

export default app;