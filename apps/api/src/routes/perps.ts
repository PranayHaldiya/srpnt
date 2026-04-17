import { Hono } from "hono";
import { z } from "zod";
import { zValidator } from "@hono/zod-validator";
import { getUser } from "./auth";
import { prisma } from "../lib/prisma";
import { decryptAgentKeypair, signAndSendTransactionWithKeypair, transferUsdcFromAgent } from "../lib/agent-keypair";
import { AgentStatus } from "@prisma/client";
import {
  PublicKey,
  TransactionInstruction,
  SYSVAR_RENT_PUBKEY,
  SystemProgram,
} from "@solana/web3.js";

type Bindings = {
  JWT_SECRET: string;
  DATABASE_URL: string;
  DIRECT_URL: string;
  SOLANA_RPC_URL: string;
  HELIUS_API_KEY: string;
  ENCRYPTION_KEY: string;
};

const perps = new Hono<{ Bindings: Bindings }>();

const JUPITER_PERPS_PROGRAM = new PublicKey(
  "PERPHjGBqRHArX4DySjwM6UJHiR3sWAatqfdBS2qQJu"
);

const USDC_MINT = new PublicKey("EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v");

const MARKET_PUBKEYS: Record<string, string> = {
  "SOL-PERP": "5Bu8PN7E2mMEWT4cMXJM47FRGAa5ZtJNM5X9mCD58afs",
  "ETH-PERP": "7PVXm1d3VCgCetRanQJ3Y6LzAiiy4hyzM1vS3ADWuceo",
  "BTC-PERP": "2tRFNH7aE7ZW3DF3Z4mPsn3LogCe3P6v3MqBPsm5ZPom",
};

async function requireUserId(c: any): Promise<string | Response> {
  const userId = await getUser(c);
  if (!userId) return c.json({ error: "Unauthorized" }, 401);
  return userId as string;
}

function getRpcUrl(c: { env: { HELIUS_API_KEY?: string; SOLANA_RPC_URL?: string } }): string {
  const heliusKey = c.env.HELIUS_API_KEY || process.env.HELIUS_API_KEY;
  if (heliusKey) {
    return `https://mainnet.helius-rpc.com/?api-key=${heliusKey}`;
  }
  return c.env.SOLANA_RPC_URL || process.env.SOLANA_RPC_URL || "https://api.mainnet-beta.solana.com";
}

async function getAssociatedTokenAddress(mint: PublicKey, owner: PublicKey): Promise<PublicKey> {
  const TOKEN_PROGRAM_ID = new PublicKey("TokenkegQfeZyiWwZ8NWGc4HsrViS3UtoS8u2Lj2uB5");
  const ASSOCIATED_PROGRAM_ID = new PublicKey("ATokenGPvbdGVxr1b2hvZbsiqW5xWH25ef7s3Y1gEVmp");

  const [address] = await PublicKey.findProgramAddress(
    [owner.toBuffer(), TOKEN_PROGRAM_ID.toBuffer(), mint.toBuffer()],
    ASSOCIATED_PROGRAM_ID
  );
  return address;
}

// ─── POST /perps/place-order ─────────────────────────────────────────────────

const PlaceOrderSchema = z.object({
  agentId: z.string(),
  market: z.string(),
  side: z.enum(["LONG", "SHORT"]),
  sizeUsd: z.number().min(1).max(100000),
  leverage: z.number().min(1).max(100),
  orderType: z.enum(["MARKET", "LIMIT"]).default("MARKET"),
  limitPrice: z.number().optional(),
  slippageBps: z.number().min(1).max(1000).default(50),
});

perps.post("/place-order", zValidator("json", PlaceOrderSchema), async (c) => {
  const userId = await requireUserId(c);
  if (userId instanceof Response) return userId;

  const body = c.req.valid("json");

  const agent = await prisma.agent.findFirst({
    where: { id: body.agentId, userId: userId as string },
  });

  if (!agent) {
    return c.json({ error: "Agent not found" }, 404);
  }

  if (agent.mode !== "LIVE") {
    return c.json({ error: "Agent is not in LIVE mode. Use paper trading endpoint." }, 400);
  }

  if (agent.status !== "RUNNING") {
    return c.json({ error: "Agent is not running" }, 400);
  }

  if (!agent.encryptedKeypair) {
    return c.json({
      status: "REQUIRES_WALLET",
      message: "Agent has no wallet. Agent keypair was not generated during creation.",
    }, 400);
  }

  const marketPubkeyStr = MARKET_PUBKEYS[body.market];
  if (!marketPubkeyStr) {
    return c.json({ error: `Unknown market: ${body.market}` }, 400);
  }

  const rpcUrl = getRpcUrl(c);

  try {
    const keypair = decryptAgentKeypair(agent.encryptedKeypair);
    const walletPubkey = keypair.publicKey;
    const perpMarket = new PublicKey(marketPubkeyStr);
    const agentUsdcAta = await getAssociatedTokenAddress(USDC_MINT, walletPubkey);

    const sizeWithLeverage = BigInt(Math.round(body.sizeUsd * 1_000_000));
    const priceLimit = BigInt(Math.round((body.limitPrice ?? 0) * 1_000_000));

    const PLACE_ORDER_DISCRIMINATOR = Buffer.from([
      0x03, 0x1a, 0x8b, 0xaf, 0x6d, 0xd4, 0x0d, 0x09,
    ]);

    const dataSize = 8 + 8 + 8 + 1;
    const data = Buffer.alloc(dataSize);
    PLACE_ORDER_DISCRIMINATOR.copy(data, 0);
    data.writeBigUInt64LE(sizeWithLeverage, 8);
    data.writeBigUInt64LE(priceLimit, 16);
    data.writeUInt8(body.side === "LONG" ? 0 : 1, 24);

    const instruction = new TransactionInstruction({
      programId: JUPITER_PERPS_PROGRAM,
      keys: [
        { pubkey: walletPubkey, isSigner: true, isWritable: true },
        { pubkey: agentUsdcAta, isSigner: false, isWritable: true },
        { pubkey: perpMarket, isSigner: false, isWritable: false },
        { pubkey: USDC_MINT, isSigner: false, isWritable: false },
        { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },
        { pubkey: SYSVAR_RENT_PUBKEY, isSigner: false, isWritable: false },
      ],
      data,
    });

    const result = await signAndSendTransactionWithKeypair(keypair, [instruction], rpcUrl);

    if (result.error) {
      return c.json({ error: "Transaction failed", details: result.error }, 500);
    }

    const signature = result.signature;

    const trade = await prisma.trade.create({
      data: {
        agentId: agent.id,
        mode: "LIVE",
        market: body.market,
        side: body.side === "LONG" ? "LONG" : "SHORT",
        orderType: body.orderType,
        sizeUsd: body.sizeUsd,
        leverage: body.leverage,
        entryPrice: 0,
        jupiterTxSignature: signature,
        status: "PENDING",
      },
    });

    return c.json({
      status: "SUBMITTED",
      txSignature: signature,
      tradeId: trade.id,
      market: body.market,
      side: body.side,
      sizeUsd: body.sizeUsd,
      leverage: body.leverage,
    });
  } catch (err: any) {
    console.error("[perps] place-order error:", err);
    return c.json({
      error: "Transaction failed",
      details: err.message ?? "Unknown error",
    }, 500);
  }
});

// ─── POST /perps/close-position ───────────────────────────────────────────────

const ClosePositionSchema = z.object({
  agentId: z.string(),
  market: z.string(),
  sizePct: z.number().min(1).max(100).default(100),
});

perps.post("/close-position", zValidator("json", ClosePositionSchema), async (c) => {
  const userId = await requireUserId(c);
  if (userId instanceof Response) return userId;

  const body = c.req.valid("json");

  const agent = await prisma.agent.findFirst({
    where: { id: body.agentId, userId: userId as string },
  });

  if (!agent) {
    return c.json({ error: "Agent not found" }, 404);
  }

  if (agent.mode !== "LIVE") {
    return c.json({ error: "Agent is not in LIVE mode" }, 400);
  }

  if (!agent.encryptedKeypair) {
    return c.json({
      status: "REQUIRES_WALLET",
      message: "Agent has no wallet.",
    }, 400);
  }

  const marketPubkeyStr = MARKET_PUBKEYS[body.market];
  if (!marketPubkeyStr) {
    return c.json({ error: `Unknown market: ${body.market}` }, 400);
  }

  const openTrade = await prisma.trade.findFirst({
    where: {
      agentId: agent.id,
      market: body.market,
      mode: "LIVE",
      status: "FILLED",
      exitPrice: null,
    },
    orderBy: { createdAt: "desc" },
  });

  if (!openTrade) {
    return c.json({ error: `No open position found for ${body.market}` }, 404);
  }

  const rpcUrl = getRpcUrl(c);

  try {
    const keypair = decryptAgentKeypair(agent.encryptedKeypair);
    const walletPubkey = keypair.publicKey;
    const perpMarket = new PublicKey(marketPubkeyStr);
    const agentUsdcAta = await getAssociatedTokenAddress(USDC_MINT, walletPubkey);

    const CLOSE_POSITION_DISCRIMINATOR = Buffer.from([
      0x0e, 0x6d, 0xbe, 0x52, 0x45, 0x0b, 0x99, 0x4a,
    ]);

    const closeSizePct = BigInt(body.sizePct);

    const dataSize = 8 + 8;
    const data = Buffer.alloc(dataSize);
    CLOSE_POSITION_DISCRIMINATOR.copy(data, 0);
    data.writeBigUInt64LE(closeSizePct, 8);

    const instruction = new TransactionInstruction({
      programId: JUPITER_PERPS_PROGRAM,
      keys: [
        { pubkey: walletPubkey, isSigner: true, isWritable: true },
        { pubkey: agentUsdcAta, isSigner: false, isWritable: true },
        { pubkey: perpMarket, isSigner: false, isWritable: false },
        { pubkey: USDC_MINT, isSigner: false, isWritable: false },
        { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },
      ],
      data,
    });

    const result = await signAndSendTransactionWithKeypair(keypair, [instruction], rpcUrl);

    if (result.error) {
      return c.json({ error: "Close position transaction failed", details: result.error }, 500);
    }

    const signature = result.signature;

    await prisma.trade.update({
      where: { id: openTrade.id },
      data: {
        status: "CANCELLED",
        closedAt: new Date(),
        jupiterTxSignature: signature,
      },
    });

    return c.json({
      status: "CLOSE_SUBMITTED",
      txSignature: signature,
      tradeId: openTrade.id,
      market: body.market,
    });
  } catch (err: any) {
    console.error("[perps] close-position error:", err);
    return c.json({
      error: "Close position transaction failed",
      details: err.message ?? "Unknown error",
    }, 500);
  }
});

// ─── GET /perps/positions/:agentId ─────────────────────────────────────────

perps.get("/positions/:agentId", async (c) => {
  const userId = await requireUserId(c);
  if (userId instanceof Response) return userId;

  const agentId = c.req.param("agentId");

  const agent = await prisma.agent.findFirst({
    where: { id: agentId, userId: userId as string },
  });

  if (!agent) {
    return c.json({ error: "Agent not found" }, 404);
  }

  const openTrades = await prisma.trade.findMany({
    where: {
      agentId,
      status: "FILLED",
      exitPrice: null,
    },
    orderBy: { createdAt: "desc" },
  });

  return c.json({
    positions: openTrades.map((t) => ({
      id: t.id,
      market: t.market,
      side: t.side.toLowerCase(),
      sizeUsd: t.sizeUsd,
      leverage: t.leverage,
      entryPrice: t.entryPrice,
      margin: t.sizeUsd / t.leverage,
      jupiterTxSignature: t.jupiterTxSignature,
      createdAt: t.createdAt.toISOString(),
    })),
  });
});

// ─── POST /perps/withdraw ────────────────────────────────────────────────────

const WithdrawSchema = z.object({
  agentId: z.string(),
  amountUsd: z.number().min(1),
  toAddress: z.string().min(32).max(44),
});

perps.post("/withdraw", zValidator("json", WithdrawSchema), async (c) => {
  const userId = await requireUserId(c);
  if (userId instanceof Response) return userId;

  const body = c.req.valid("json");

  const agent = await prisma.agent.findFirst({
    where: { id: body.agentId, userId: userId as string },
  });

  if (!agent) {
    return c.json({ error: "Agent not found" }, 404);
  }

  if (!agent.encryptedKeypair) {
    return c.json({ error: "Agent has no wallet" }, 400);
  }

  if (agent.status === AgentStatus.RUNNING) {
    return c.json({ error: "Cannot withdraw while agent is running. Stop the agent first." }, 400);
  }

  const rpcUrl = getRpcUrl(c);

  try {
    const keypair = decryptAgentKeypair(agent.encryptedKeypair);
    const result = await transferUsdcFromAgent(keypair, body.toAddress, body.amountUsd, rpcUrl);

    if (result.error) {
      return c.json({ error: "Withdrawal failed", details: result.error }, 500);
    }

    return c.json({
      status: "WITHDRAWN",
      txSignature: result.signature,
      amountUsd: body.amountUsd,
      toAddress: body.toAddress,
    });
  } catch (err: any) {
    console.error("[perps] withdraw error:", err);
    return c.json({
      error: "Withdrawal failed",
      details: err.message ?? "Unknown error",
    }, 500);
  }
});

export const perpsRoutes = perps;
