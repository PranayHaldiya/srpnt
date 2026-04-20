import { Hono } from "hono";
import { z } from "zod";
import { zValidator } from "@hono/zod-validator";
import { prisma } from "../lib/prisma";
import { getUser } from "./auth";
import { generateAgentKeypair } from "../lib/agent-keypair";
import { startAgentRuntime, stopAgentRuntime, type AgentRuntimeConfig } from "../lib/runtime-trigger";

type AgentStatus = "RUNNING" | "PAUSED" | "STOPPED" | "ERROR";
type AgentMode = "PAPER" | "LIVE";
type HostingProvider = "HELIUS" | "RAILWAY" | "LOCAL";

const AGENT_STATUS = {
  RUNNING: "RUNNING",
  PAUSED: "PAUSED",
  STOPPED: "STOPPED",
  ERROR: "ERROR",
} as const satisfies Record<string, AgentStatus>;

const AGENT_MODE = {
  PAPER: "PAPER",
  LIVE: "LIVE",
} as const satisfies Record<string, AgentMode>;

function splitCsv(value: string): string[] {
  return value
    .split(",")
    .map((entry) => entry.trim())
    .filter(Boolean);
}

function joinCsv(values?: string[]): string {
  return (values ?? [])
    .map((entry) => entry.trim())
    .filter(Boolean)
    .join(",");
}

type Bindings = {
  JWT_SECRET: string;
  DATABASE_URL: string;
  DOCKER_COMPOSE_FILE?: string;
  RAILWAY_API_KEY?: string;
  RAILWAY_PROJECT_ID?: string;
};

const agents = new Hono<{ Bindings: Bindings }>();

// ─── Auth helper ─────────────────────────────────────────────────────────────

async function requireUserId(c: any): Promise<string | Response> {
  const userId = await getUser(c);
  if (!userId) {
    return c.json({ error: "Unauthorized" }, 401);
  }
  return userId;
}

// ─── Validation schemas ────────────────────────────────────────────────────

const RiskLimitsSchema = z.object({
  maxPositionPct: z.number().min(1).max(50),
  maxLeverage: z.number().min(1).max(100),
  dailyDrawdownPct: z.number().min(1).max(75),
  weeklyDrawdownPct: z.number().min(1).max(90).optional(),
  maxOpenPositions: z.number().min(1).max(10),
  maxOrderSizeUsd: z.number().min(100).max(100000),
  cooldownAfterLossMin: z.number().min(1).max(120),
  allowedMarkets: z.array(z.string()),
  forbiddenMarkets: z.array(z.string()).optional(),
});

const CreateAgentSchema = z.object({
  name: z.string().min(1).max(100),
  persona: z.enum(["DEGEN", "CFO", "QUANT", "CUSTOM"]),
  systemPrompt: z.string().min(10),
  visibility: z.enum(["PRIVATE", "UNLISTED", "PUBLIC"]).default("PRIVATE"),
  mode: z.enum(["PAPER", "LIVE"]).default("PAPER"),
  riskLimits: RiskLimitsSchema,
  llmProvider: z.string(),
  llmApiKeyEncrypted: z.string(),
  llmModel: z.string(),
  hostingProvider: z.enum(["RAILWAY", "LOCAL"]).default("LOCAL"),
  hostingApiKeyEncrypted: z.string().optional(),
});

const UpdateAgentSchema = z.object({
  name: z.string().min(1).max(100).optional(),
  systemPrompt: z.string().min(10).optional(),
  visibility: z.enum(["PRIVATE", "UNLISTED", "PUBLIC"]).optional(),
  maxPositionPct: z.number().min(1).max(50).optional(),
  maxLeverage: z.number().min(1).max(100).optional(),
  dailyDrawdownPct: z.number().min(1).max(75).optional(),
  weeklyDrawdownPct: z.number().min(1).max(90).optional(),
  maxOpenPositions: z.number().min(1).max(10).optional(),
  maxOrderSizeUsd: z.number().min(100).max(100000).optional(),
  cooldownAfterLossMin: z.number().min(1).max(120).optional(),
  allowedMarkets: z.array(z.string()).optional(),
  forbiddenMarkets: z.array(z.string()).optional(),
});

// ─── GET /agents ─────────────────────────────────────────────────────────────

agents.get("/", async (c) => {
  const userId = await requireUserId(c);
  if (userId instanceof Response) return userId;

  const userAgents = await prisma.agent.findMany({
    where: { userId: userId as string },
    orderBy: { createdAt: "desc" },
    include: {
      _count: { select: { trades: true } },
    },
  });

  return c.json({
    agents: userAgents.map((a) => ({
      id: a.id,
      name: a.name,
      persona: a.persona.toLowerCase(),
      visibility: a.visibility.toLowerCase(),
      mode: a.mode.toLowerCase(),
      status: a.status.toLowerCase(),
      riskLimits: {
        maxPositionPct: a.maxPositionPct,
        maxLeverage: a.maxLeverage,
        dailyDrawdownPct: a.dailyDrawdownPct,
        weeklyDrawdownPct: a.weeklyDrawdownPct,
        maxOpenPositions: a.maxOpenPositions,
        maxOrderSizeUsd: a.maxOrderSizeUsd,
        cooldownAfterLossMin: a.cooldownAfterLossMin,
        allowedMarkets: splitCsv(a.allowedMarkets),
        forbiddenMarkets: splitCsv(a.forbiddenMarkets),
      },
      llmProvider: a.llmProvider,
      llmModel: a.llmModel,
      totalPnl: a.totalPnl,
      winRate: a.winRate,
      sharpeRatio: a.sharpeRatio ?? null,
      maxDrawdown: a.maxDrawdown,
      agentPubkey: a.agentPubkey,
      totalTrades: a._count.trades,
      createdAt: a.createdAt.toISOString(),
      updatedAt: a.updatedAt.toISOString(),
    })),
  });
});

// ─── POST /agents ─────────────────────────────────────────────────────────────

agents.post("/", zValidator("json", CreateAgentSchema), async (c) => {
  const userId = await requireUserId(c);
  if (userId instanceof Response) return userId;

  const body = c.req.valid("json");

  const { pubkey: agentPubkey, encryptedKeypair } = generateAgentKeypair();

  const agent = await prisma.agent.create({
    data: {
      userId: userId as string,
      name: body.name,
      persona: body.persona,
      systemPrompt: body.systemPrompt,
      visibility: body.visibility,
      mode: body.mode,
      status: AGENT_STATUS.STOPPED,
      encryptedKeypair,
      agentPubkey,
      llmProvider: body.llmProvider,
      llmApiKeyEnc: body.llmApiKeyEncrypted,
      llmModel: body.llmModel,
      hostingProvider: body.hostingProvider,
      hostingApiKeyEnc: body.hostingApiKeyEncrypted,
      maxPositionPct: body.riskLimits.maxPositionPct,
      maxLeverage: body.riskLimits.maxLeverage,
      dailyDrawdownPct: body.riskLimits.dailyDrawdownPct,
      weeklyDrawdownPct: body.riskLimits.weeklyDrawdownPct ?? 25,
      maxOpenPositions: body.riskLimits.maxOpenPositions,
      maxOrderSizeUsd: body.riskLimits.maxOrderSizeUsd,
      cooldownAfterLossMin: body.riskLimits.cooldownAfterLossMin,
      allowedMarkets: joinCsv(body.riskLimits.allowedMarkets),
      forbiddenMarkets: joinCsv(body.riskLimits.forbiddenMarkets),
    },
  });

  return c.json({ agent: { ...agent, agentPubkey } }, 201);
});

// ─── GET /agents/:id ──────────────────────────────────────────────────────────

agents.get("/:id", async (c) => {
  const userId = await requireUserId(c);
  if (userId instanceof Response) return userId;

  const id = c.req.param("id");
  const agent = await prisma.agent.findFirst({
    where: { id, userId: userId as string },
    include: { _count: { select: { trades: true } } },
  });

  if (!agent) {
    return c.json({ error: "Agent not found" }, 404);
  }

  return c.json({
    agent: {
      id: agent.id,
      name: agent.name,
      persona: agent.persona.toLowerCase(),
      systemPrompt: agent.systemPrompt,
      visibility: agent.visibility.toLowerCase(),
      mode: agent.mode.toLowerCase(),
      status: agent.status.toLowerCase(),
      riskLimits: {
        maxPositionPct: agent.maxPositionPct,
        maxLeverage: agent.maxLeverage,
        dailyDrawdownPct: agent.dailyDrawdownPct,
        weeklyDrawdownPct: agent.weeklyDrawdownPct,
        maxOpenPositions: agent.maxOpenPositions,
        maxOrderSizeUsd: agent.maxOrderSizeUsd,
        cooldownAfterLossMin: agent.cooldownAfterLossMin,
        allowedMarkets: splitCsv(agent.allowedMarkets),
        forbiddenMarkets: splitCsv(agent.forbiddenMarkets),
      },
      llmProvider: agent.llmProvider,
      llmModel: agent.llmModel,
      totalPnl: agent.totalPnl,
      winRate: agent.winRate,
      sharpeRatio: agent.sharpeRatio ?? null,
      maxDrawdown: agent.maxDrawdown,
      agentPubkey: agent.agentPubkey,
      totalTrades: agent._count.trades,
      createdAt: agent.createdAt.toISOString(),
      updatedAt: agent.updatedAt.toISOString(),
      paperStartDate: agent.paperStartDate?.toISOString() ?? null,
    },
  });
});

// ─── PATCH /agents/:id ───────────────────────────────────────────────────────

agents.patch("/:id", zValidator("json", UpdateAgentSchema), async (c) => {
  const userId = await requireUserId(c);
  if (userId instanceof Response) return userId;

  const id = c.req.param("id");
  const updates = c.req.valid("json");

  const existing = await prisma.agent.findFirst({
    where: { id, userId: userId as string },
  });

  if (!existing) {
    return c.json({ error: "Agent not found" }, 404);
  }

  const agent = await prisma.agent.update({
    where: { id },
    data: {
      ...updates,
      allowedMarkets:
        updates.allowedMarkets !== undefined
          ? joinCsv(updates.allowedMarkets)
          : undefined,
      forbiddenMarkets:
        updates.forbiddenMarkets !== undefined
          ? joinCsv(updates.forbiddenMarkets)
          : undefined,
    },
  });

  return c.json({
    agent: {
      id: agent.id,
      name: agent.name,
      persona: agent.persona.toLowerCase(),
      systemPrompt: agent.systemPrompt,
      visibility: agent.visibility.toLowerCase(),
      mode: agent.mode.toLowerCase(),
      status: agent.status.toLowerCase(),
      riskLimits: {
        maxPositionPct: agent.maxPositionPct,
        maxLeverage: agent.maxLeverage,
        dailyDrawdownPct: agent.dailyDrawdownPct,
        weeklyDrawdownPct: agent.weeklyDrawdownPct,
        maxOpenPositions: agent.maxOpenPositions,
        maxOrderSizeUsd: agent.maxOrderSizeUsd,
        cooldownAfterLossMin: agent.cooldownAfterLossMin,
        allowedMarkets: splitCsv(agent.allowedMarkets),
        forbiddenMarkets: splitCsv(agent.forbiddenMarkets),
      },
      llmProvider: agent.llmProvider,
      llmModel: agent.llmModel,
      totalPnl: agent.totalPnl,
      winRate: agent.winRate,
      sharpeRatio: agent.sharpeRatio ?? null,
      maxDrawdown: agent.maxDrawdown,
      agentPubkey: agent.agentPubkey,
      createdAt: agent.createdAt.toISOString(),
      updatedAt: agent.updatedAt.toISOString(),
    },
  });
});

// ─── DELETE /agents/:id ───────────────────────────────────────────────────────

agents.delete("/:id", async (c) => {
  const userId = await requireUserId(c);
  if (userId instanceof Response) return userId;

  const id = c.req.param("id");

  const existing = await prisma.agent.findFirst({
    where: { id, userId: userId as string },
  });

  if (!existing) {
    return c.json({ error: "Agent not found" }, 404);
  }

  // Stop agent if running
  if (existing.status === AGENT_STATUS.RUNNING) {
    await prisma.agent.update({
      where: { id },
      data: { status: AGENT_STATUS.STOPPED },
    });
  }

  await prisma.agent.delete({ where: { id } });

  return c.json({ success: true });
});

// ─── POST /agents/:id/start ──────────────────────────────────────────────────

agents.post("/:id/start", async (c) => {
  const userId = await requireUserId(c);
  if (userId instanceof Response) return userId;

  const id = c.req.param("id");

  const agent = await prisma.agent.findFirst({
    where: { id, userId: userId as string },
  });

  if (!agent) {
    return c.json({ error: "Agent not found" }, 404);
  }

  if (agent.status === AGENT_STATUS.RUNNING) {
    return c.json({ error: "Agent is already running" }, 400);
  }

  const runtime = await startAgentRuntime(
    {
      agentId: id,
      mode: agent.mode,
      persona: agent.persona,
      systemPrompt: agent.systemPrompt,
      llmProvider: agent.llmProvider,
      llmApiKey: agent.llmApiKeyEnc,
      llmModel: agent.llmModel,
      agentPubkey: agent.agentPubkey,
      maxPositionPct: agent.maxPositionPct,
      maxLeverage: agent.maxLeverage,
      dailyDrawdownPct: agent.dailyDrawdownPct,
      weeklyDrawdownPct: agent.weeklyDrawdownPct,
      maxOpenPositions: agent.maxOpenPositions,
      maxOrderSizeUsd: agent.maxOrderSizeUsd,
      cooldownAfterLossMin: agent.cooldownAfterLossMin,
      allowedMarkets: agent.allowedMarkets,
      forbiddenMarkets: agent.forbiddenMarkets,
      paperBalance: agent.paperBalance,
    } satisfies AgentRuntimeConfig,
    agent.hostingProvider as HostingProvider,
    userId as string,
    agent.runtimeContainerId,
    agent.hostingApiKeyEnc,
  );

  if (!runtime.triggered) {
    await prisma.agent.update({
      where: { id },
      data: { status: AGENT_STATUS.ERROR },
    });
    return c.json(
      {
        error: "Failed to start agent runtime",
        details: runtime.error ?? "Unknown runtime error",
      },
      502
    );
  }

  const updateData: Record<string, unknown> = {};
  if (runtime.containerId) updateData.runtimeContainerId = runtime.containerId;
  if (runtime.endpoint) updateData.runtimeEndpoint = runtime.endpoint;

  const updated = await prisma.agent.update({
    where: { id },
    data: {
      status: AGENT_STATUS.RUNNING,
      paperStartDate:
        agent.mode === AGENT_MODE.PAPER && !agent.paperStartDate
          ? new Date()
          : agent.paperStartDate,
      ...updateData,
    },
  });

  return c.json({
    success: true,
    status: updated.status.toLowerCase(),
    runtimeEndpoint: runtime.endpoint || updated.runtimeEndpoint,
    runtimeTriggered: runtime.triggered,
    runtimeMethod: runtime.method,
    runtimeError: runtime.error,
  });
});

// ─── POST /agents/:id/stop ──────────────────────────────────────────────────

agents.post("/:id/stop", async (c) => {
  const userId = await requireUserId(c);
  if (userId instanceof Response) return userId;

  const id = c.req.param("id");

  const agent = await prisma.agent.findFirst({
    where: { id, userId: userId as string },
  });

  if (!agent) {
    return c.json({ error: "Agent not found" }, 404);
  }

  const updated = await prisma.agent.update({
    where: { id },
    data: { status: AGENT_STATUS.STOPPED },
  });

  const runtime = await stopAgentRuntime(
    id,
    agent.hostingProvider as HostingProvider,
    agent.runtimeContainerId,
    agent.hostingApiKeyEnc,
  );

  return c.json({
    success: true,
    status: updated.status.toLowerCase(),
    runtimeTriggered: runtime.triggered,
    runtimeMethod: runtime.method,
    runtimeError: runtime.error,
  });
});

// ─── POST /agents/:id/pause ─────────────────────────────────────────────────

agents.post("/:id/pause", async (c) => {
  const userId = await requireUserId(c);
  if (userId instanceof Response) return userId;

  const id = c.req.param("id");

  const agent = await prisma.agent.findFirst({
    where: { id, userId: userId as string },
  });

  if (!agent) {
    return c.json({ error: "Agent not found" }, 404);
  }

  const updated = await prisma.agent.update({
    where: { id },
    data: { status: AGENT_STATUS.PAUSED },
  });

  return c.json({ success: true, status: updated.status.toLowerCase() });
});

// ─── PATCH /agents/:id/mode ──────────────────────────────────────────────────

agents.patch("/:id/mode", async (c) => {
  const userId = await requireUserId(c);
  if (userId instanceof Response) return userId;

  const id = c.req.param("id");
  const { mode } = await c.req.json();

  if (!["PAPER", "LIVE", "paper", "live"].includes(mode)) {
    return c.json({ error: "Invalid mode. Must be PAPER or LIVE" }, 400);
  }

  const newMode = mode.toUpperCase() === "LIVE" ? AGENT_MODE.LIVE : AGENT_MODE.PAPER;

  const agent = await prisma.agent.findFirst({
    where: { id, userId: userId as string },
  });

  if (!agent) {
    return c.json({ error: "Agent not found" }, 404);
  }

  // Transition guard: live mode requires 7-day paper history
  if (newMode === AGENT_MODE.LIVE) {
    const sevenDaysAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
    const paperStartDate = agent.paperStartDate;

    if (!paperStartDate || paperStartDate > sevenDaysAgo) {
      const daysActive = paperStartDate
        ? Math.floor((Date.now() - paperStartDate.getTime()) / (1000 * 60 * 60 * 24))
        : 0;
      return c.json({
        error: "Paper trading history insufficient",
        details: `Requires 7 days of paper trading. Currently: ${daysActive} days.`,
        daysActive,
        required: 7,
      }, 403);
    }

    const tradeCount = await prisma.trade.count({
      where: { agentId: id, mode: AGENT_MODE.PAPER },
    });

    if (tradeCount < 10) {
      return c.json({
        error: "Insufficient paper trading history",
        details: `Requires at least 10 paper trades. Currently: ${tradeCount}.`,
        tradeCount,
        required: 10,
      }, 403);
    }
  }

  const updated = await prisma.agent.update({
    where: { id },
    data: { mode: newMode },
  });

  return c.json({ success: true, mode: updated.mode.toLowerCase() });
});

// ─── GET /agents/:id/trades ──────────────────────────────────────────────────

agents.get("/:id/trades", async (c) => {
  const userId = await requireUserId(c);
  if (userId instanceof Response) return userId;

  const id = c.req.param("id");
  const limit = parseInt(c.req.query("limit") ?? "20");
  const offset = parseInt(c.req.query("offset") ?? "0");

  const agent = await prisma.agent.findFirst({
    where: { id, userId: userId as string },
  });

  if (!agent) {
    return c.json({ error: "Agent not found" }, 404);
  }

  const [trades, total] = await Promise.all([
    prisma.trade.findMany({
      where: { agentId: id },
      orderBy: { createdAt: "desc" },
      take: limit,
      skip: offset,
    }),
    prisma.trade.count({ where: { agentId: id } }),
  ]);

  return c.json({
    trades: trades.map((t) => ({
      ...t,
      mode: t.mode.toLowerCase(),
      side: t.side.toLowerCase(),
      orderType: t.orderType.toLowerCase(),
      status: t.status.toLowerCase(),
      createdAt: t.createdAt.toISOString(),
      closedAt: t.closedAt?.toISOString() ?? null,
    })),
    pagination: { limit, offset, total },
  });
});

// ─── GET /agents/:id/performance ─────────────────────────────────────────────

agents.get("/:id/performance", async (c) => {
  const userId = await requireUserId(c);
  if (userId instanceof Response) return userId;

  const id = c.req.param("id");

  const agent = await prisma.agent.findFirst({
    where: { id, userId: userId as string },
  });

  if (!agent) {
    return c.json({ error: "Agent not found" }, 404);
  }

  const snapshots = await prisma.portfolioSnapshot.findMany({
    where: { agentId: id },
    orderBy: { recordedAt: "asc" },
    take: 30,
  });

  return c.json({
    performance: {
      totalPnl: agent.totalPnl,
      winRate: agent.winRate,
      sharpeRatio: agent.sharpeRatio ?? null,
      maxDrawdown: agent.maxDrawdown,
    },
    history: snapshots.map((s) => ({
      date: s.recordedAt.toISOString().split("T")[0],
      value: s.totalValueUsd,
      unrealizedPnl: s.unrealizedPnl,
    })),
  });
});

// ─── GET /agents/:id/logs (SSE) ──────────────────────────────────────────────

agents.get("/:id/logs", async (c) => {
  const userId = await requireUserId(c);
  if (userId instanceof Response) return userId;

  const id = c.req.param("id");

  const agent = await prisma.agent.findFirst({
    where: { id, userId: userId as string },
  });

  if (!agent) {
    return c.json({ error: "Agent not found" }, 404);
  }

  const encoder = new TextEncoder();

  const stream = new ReadableStream({
    async start(controller) {
      const send = (data: object) => {
        controller.enqueue(encoder.encode(`data: ${JSON.stringify(data)}\n\n`));
      };

      send({ type: "connected", agentId: id, status: agent.status.toLowerCase() });

      if (agent.status !== AGENT_STATUS.RUNNING) {
        send({ type: "done", message: "Agent is not running" });
        controller.close();
        return;
      }

      // In production: tail logs from agent runtime
      // For now: send recent risk events
      const recentEvents = await prisma.riskEvent.findMany({
        where: { agentId: id },
        orderBy: { createdAt: "desc" },
        take: 10,
      });

      for (const event of recentEvents) {
        send({
          level: event.eventType === "CIRCUIT_BREAKER" ? "ERROR" : "WARN",
          message: `Risk event: ${event.eventType}`,
          details: event.details,
          ts: event.createdAt.toISOString(),
        });
        await new Promise((r) => setTimeout(r, 300));
      }

      send({ type: "info", message: `Agent ${agent.name} running in ${agent.mode.toLowerCase()} mode` });
      send({ type: "done" });
      controller.close();
    },
  });

  return c.body(stream, 200, {
    "Content-Type": "text/event-stream",
    "Cache-Control": "no-cache",
    Connection: "keep-alive",
  });
});

// ─── GET /agents/:id/risk-status ──────────────────────────────────────────────

agents.get("/:id/risk-status", async (c) => {
  const userId = await requireUserId(c);
  if (userId instanceof Response) return userId;

  const id = c.req.param("id");

  const agent = await prisma.agent.findFirst({
    where: { id, userId: userId as string },
  });

  if (!agent) {
    return c.json({ error: "Agent not found" }, 404);
  }

  // Calculate from recent trades and positions
  const now = new Date();
  const dayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());

  const todayTrades = await prisma.trade.findMany({
    where: {
      agentId: id,
      createdAt: { gte: dayStart },
    },
  });

  const todayPnl = todayTrades.reduce((sum, t) => sum + (t.realizedPnl ?? 0), 0);

  return c.json({
    riskStatus: {
      dailyDrawdownUsed: Math.abs(Math.min(0, todayPnl)),
      dailyDrawdownLimit: agent.dailyDrawdownPct,
      positionsUsed: 0,
      positionsLimit: agent.maxOpenPositions,
      leverageUsed: 0,
      leverageLimit: agent.maxLeverage,
      orderSizeUsed: 0,
      orderSizeLimit: agent.maxOrderSizeUsd,
      cooldownActive: false,
      cooldownEndsAt: null,
      agentLimits: {
        maxPositionPct: agent.maxPositionPct,
        maxLeverage: agent.maxLeverage,
        dailyDrawdownPct: agent.dailyDrawdownPct,
        weeklyDrawdownPct: agent.weeklyDrawdownPct,
        maxOpenPositions: agent.maxOpenPositions,
        maxOrderSizeUsd: agent.maxOrderSizeUsd,
        cooldownAfterLossMin: agent.cooldownAfterLossMin,
        allowedMarkets: splitCsv(agent.allowedMarkets),
      },
    },
  });
});

// ─── GET /agents/:id/paper-readiness ──────────────────────────────────────────

agents.get("/:id/paper-readiness", async (c) => {
  const userId = await requireUserId(c);
  if (userId instanceof Response) return userId;

  const id = c.req.param("id");

  const agent = await prisma.agent.findFirst({
    where: { id, userId: userId as string },
  });

  if (!agent) {
    return c.json({ error: "Agent not found" }, 404);
  }

  const daysActive = agent.paperStartDate
    ? Math.floor((Date.now() - agent.paperStartDate.getTime()) / (1000 * 60 * 60 * 24))
    : 0;

  const tradeCount = await prisma.trade.count({
    where: { agentId: id, mode: AGENT_MODE.PAPER },
  });

  const maxDrawdownPct = agent.maxDrawdown;

  return c.json({
    ready: daysActive >= 7 && tradeCount >= 10 && maxDrawdownPct < 25,
    checks: {
      daysActive: { value: daysActive, required: 7, passed: daysActive >= 7 },
      tradeCount: { value: tradeCount, required: 10, passed: tradeCount >= 10 },
      maxDrawdown: { value: maxDrawdownPct, limit: 25, passed: maxDrawdownPct < 25 },
    },
  });
});

export const agentRoutes = agents;
