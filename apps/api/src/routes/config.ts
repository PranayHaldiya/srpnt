import { Hono } from "hono";
import { z } from "zod";
import { zValidator } from "@hono/zod-validator";
import { prisma } from "../lib/prisma";
import { getUser } from "./auth";
import crypto from "crypto";

type Bindings = {
  JWT_SECRET: string;
  DATABASE_URL: string;
};

const config = new Hono<{ Bindings: Bindings }>();

// ─── Encryption helpers ────────────────────────────────────────────────────

const ENCRYPTION_KEY = process.env.ENCRYPTION_KEY ?? "srpnt-dev-encryption-key-change-32ch";

function encrypt(plaintext: string): string {
  const iv = crypto.randomBytes(16);
  const key = crypto.scryptSync(ENCRYPTION_KEY, "srpnt-salt", 32);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return `${iv.toString("hex")}:${authTag.toString("hex")}:${encrypted.toString("hex")}`;
}

function decrypt(ciphertext: string): string {
  const parts = ciphertext.split(":");
  const iv = Buffer.from(parts[0]!, "hex");
  const authTag = Buffer.from(parts[1]!, "hex");
  const encrypted = Buffer.from(parts[2]!, "hex");
  const key = crypto.scryptSync(ENCRYPTION_KEY, "srpnt-salt", 32);
  const decipher = crypto.createDecipheriv("aes-256-gcm", key, iv);
  decipher.setAuthTag(authTag);
  const decrypted = Buffer.concat([decipher.update(encrypted), decipher.final()]);
  return decrypted.toString("utf8");
}

// ─── PUT /config/llm ─────────────────────────────────────────────────────────

const llmSchema = z.object({
  provider: z.enum(["openai", "anthropic", "deepseek", "openrouter", "custom"]),
  apiKey: z.string().min(1),
  model: z.string().optional(),
});

config.put("/llm", zValidator("json", llmSchema), async (c) => {
  const userId = await getUser(c);
  if (!userId) return c.json({ error: "Unauthorized" }, 401);

  const { provider, apiKey, model } = c.req.valid("json");

  const keyPrefix = apiKey.slice(-4);
  const keyEnc = encrypt(apiKey);

  await prisma.apiKey.upsert({
    where: {
      userId_provider: { userId, provider },
    },
    update: {
      keyEnc,
      keyPrefix,
    },
    create: {
      userId,
      provider,
      keyEnc,
      keyPrefix,
    },
  });

  return c.json({ success: true, provider, keyPrefix, message: "LLM config saved" });
});

// ─── GET /config/llm ──────────────────────────────────────────────────────────

config.get("/llm", async (c) => {
  const userId = await getUser(c);
  if (!userId) return c.json({ error: "Unauthorized" }, 401);

  const keys = await prisma.apiKey.findMany({
    where: { userId },
  });

  return c.json({
    configs: keys.map((k) => ({
      provider: k.provider,
      keyPrefix: k.keyPrefix,
      createdAt: k.createdAt.toISOString(),
    })),
  });
});

// ─── PUT /config/hosting ────────────────────────────────────────────────────

const hostingSchema = z.object({
  provider: z.enum(["helius", "railway", "local", "HELIUS", "RAILWAY", "LOCAL"]),
  apiKey: z.string().optional(),
});

config.put("/hosting", zValidator("json", hostingSchema), async (c) => {
  const userId = await getUser(c);
  if (!userId) return c.json({ error: "Unauthorized" }, 401);

  const { provider, apiKey } = c.req.valid("json");

  if (apiKey) {
    const keyPrefix = apiKey.slice(-4);
    const keyEnc = encrypt(apiKey);

    await prisma.apiKey.upsert({
      where: {
        userId_provider: { userId, provider },
      },
      update: { keyEnc, keyPrefix },
      create: { userId, provider, keyEnc, keyPrefix },
    });
  }

  return c.json({ success: true, provider, message: "Hosting config saved" });
});

// ─── POST /config/telegram/pair ──────────────────────────────────────────────

config.post("/telegram/pair", async (c) => {
  const userId = await getUser(c);
  if (!userId) return c.json({ error: "Unauthorized" }, 401);

  const code = Math.floor(100000 + Math.random() * 900000).toString();

  // Store pairing code in user record for verification
  // In production: use Redis with 5min TTL
  const expiresAt = new Date(Date.now() + 5 * 60 * 1000);

  return c.json({
    code,
    expiresAt: expiresAt.toISOString(),
    instructions: "Send this code to @SRPNTBot on Telegram",
  });
});

// ─── POST /config/telegram/verify ────────────────────────────────────────────

const telegramVerifySchema = z.object({
  chatId: z.string(),
  username: z.string().optional(),
  code: z.string(),
});

config.post("/telegram/verify", zValidator("json", telegramVerifySchema), async (c) => {
  const userId = await getUser(c);
  if (!userId) return c.json({ error: "Unauthorized" }, 401);

  const { chatId, username } = c.req.valid("json");

  // In production: verify the code matches what was issued
  await prisma.user.update({
    where: { id: userId },
    data: {
      telegramChatId: chatId,
      telegramUsername: username ?? null,
    },
  });

  return c.json({ success: true, chatId, username });
});

// ─── GET /config/telegram/status ─────────────────────────────────────────────

config.get("/telegram/status", async (c) => {
  const userId = await getUser(c);
  if (!userId) return c.json({ error: "Unauthorized" }, 401);

  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { telegramChatId: true, telegramUsername: true },
  });

  if (!user) {
    return c.json({ error: "User not found" }, 404);
  }

  return c.json({
    paired: !!user.telegramChatId,
    chatId: user.telegramChatId,
    username: user.telegramUsername,
  });
});

// ─── POST /config/telegram/disconnect ────────────────────────────────────────

config.post("/telegram/disconnect", async (c) => {
  const userId = await getUser(c);
  if (!userId) return c.json({ error: "Unauthorized" }, 401);

  await prisma.user.update({
    where: { id: userId },
    data: {
      telegramChatId: null,
      telegramUsername: null,
    },
  });

  return c.json({ success: true });
});

export const configRoutes = config;