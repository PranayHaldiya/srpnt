import { Hono } from "hono";
import { z } from "zod";
import { zValidator } from "@hono/zod-validator";
import { getCookie, setCookie, deleteCookie } from "hono/cookie";
import * as jose from "jose";
import nacl from "tweetnacl";
import { prisma } from "../lib/prisma";
import { createEmbeddedSolanaWallet, getWalletAddress } from "../lib/privy";
import { generateAgentKeypair } from "../lib/agent-keypair";
import fs from "fs";
import path from "path";

type Bindings = {
  JWT_SECRET: string;
  DATABASE_URL: string;
  DIRECT_URL: string;
  UPSTASH_REDIS_REST_URL: string;
  UPSTASH_REDIS_REST_TOKEN: string;
  PRIVY_APP_ID: string;
  PRIVY_APP_SECRET: string;
  PRIVY_AUTHORIZATION_KEY: string;
  ENCRYPTION_KEY: string;
  HELIUS_API_KEY: string;
};

const auth = new Hono<{ Bindings: Bindings }>();

const JWT_SECRET_DEFAULT = "srpnt-dev-secret-change-in-production-32chars";

function getSecret(c: { env: { JWT_SECRET?: string } }) {
  return new TextEncoder().encode(c.env.JWT_SECRET || process.env.JWT_SECRET || JWT_SECRET_DEFAULT);
}

// ─── Nonce store (file-based, survives restarts) ──────────────────────────────

const NONCE_DIR = process.env.NONCE_DIR || "/tmp/srpnt-nonces";

function getNoncePath(walletAddress: string) {
  return path.join(NONCE_DIR, `${walletAddress}.json`);
}

function nonceSet(walletAddress: string, nonce: string, expiresAt: number) {
  try {
    fs.mkdirSync(NONCE_DIR, { recursive: true });
    fs.writeFileSync(getNoncePath(walletAddress), JSON.stringify({ nonce, expiresAt }));
  } catch {}
}

function nonceGet(walletAddress: string): { nonce: string; expiresAt: number } | null {
  try {
    const filePath = getNoncePath(walletAddress);
    if (!fs.existsSync(filePath)) return null;
    const data = JSON.parse(fs.readFileSync(filePath, "utf8"));
    if (data.expiresAt < Date.now()) {
      fs.unlinkSync(filePath);
      return null;
    }
    return data;
  } catch {
    return null;
  }
}

function nonceDelete(walletAddress: string) {
  try {
    const filePath = getNoncePath(walletAddress);
    if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
  } catch {}
}

function nonceCleanup() {
  try {
    if (!fs.existsSync(NONCE_DIR)) return;
    const files = fs.readdirSync(NONCE_DIR);
    const now = Date.now();
    for (const file of files) {
      if (!file.endsWith(".json")) continue;
      try {
        const data = JSON.parse(fs.readFileSync(path.join(NONCE_DIR, file), "utf8"));
        if (data.expiresAt < now) fs.unlinkSync(path.join(NONCE_DIR, file));
      } catch {
        fs.unlinkSync(path.join(NONCE_DIR, file));
      }
    }
  } catch {}
}

setInterval(nonceCleanup, 60_000);
nonceCleanup();

// ─── SIWS Challenge ──────────────────────────────────────────────────────────

const challengeQuerySchema = z.object({
  walletAddress: z.string().min(32).max(44),
});

auth.get("/siws/challenge", async (c) => {
  const result = challengeQuerySchema.safeParse({
    walletAddress: c.req.query("walletAddress"),
  });

  if (!result.success) {
    return c.json({ error: "Invalid wallet address", details: result.error.flatten() }, 400);
  }

  const { walletAddress } = result.data;

  const nonce = crypto.randomUUID();
  const issuedAt = new Date().toISOString();
  const message = `srpnt.trade wants you to sign in with your Solana account:\n${walletAddress}\n\nSign this message to authenticate with SRPNT.\n\nNonce: ${nonce}\nIssued At: ${issuedAt}`;

  nonceSet(walletAddress, nonce, Date.now() + 5 * 60 * 1000);

  return c.json({ message, nonce, domain: "srpnt.trade" });
});

// ─── SIWS Verify ────────────────────────────────────────────────────────────

const verifySchema = z.object({
  walletAddress: z.string().min(32).max(44),
  signature: z.union([z.string(), z.array(z.number())]),
  message: z.string(),
  nonce: z.string(),
});

auth.post("/siws/verify", zValidator("json", verifySchema), async (c) => {
  const { walletAddress, signature, message, nonce } = c.req.valid("json");

  // Verify nonce
  const stored = nonceGet(walletAddress);
  if (!stored || stored.nonce !== nonce || stored.expiresAt < Date.now()) {
    return c.json({ error: "Invalid or expired nonce" }, 401);
  }
  nonceDelete(walletAddress);

  // Verify Ed25519 signature
  try {
    let sigBytes: Uint8Array;
    if (typeof signature === "string") {
      sigBytes = new Uint8Array(Buffer.from(signature, "base64"));
    } else {
      sigBytes = new Uint8Array(signature);
    }

    const msgBytes = new TextEncoder().encode(message);
    const pubkeyBytes = new Uint8Array(Buffer.from(walletAddress, "base64"));

    const verified = nacl.sign.detached.verify(msgBytes, sigBytes, pubkeyBytes);

    if (!verified) {
      return c.json({ error: "Invalid signature" }, 401);
    }
  } catch (err) {
    console.error("Signature verification error:", err);
    return c.json({ error: "Signature verification failed" }, 401);
  }

  // Find or create user
  const user = await prisma.user.upsert({
    where: { solanaPubkey: walletAddress },
    update: {},
    create: {
      solanaPubkey: walletAddress,
    },
  });

  // Issue JWT
  const secret = getSecret(c);
  const token = await new jose.SignJWT({
    sub: user.id,
    solanaPubkey: walletAddress,
    nonce,
    type: "siws",
  })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime("30d")
    .sign(secret);

  setCookie(c, "srpnt_token", token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "Lax",
    maxAge: 30 * 24 * 60 * 60,
    path: "/",
  });

  return c.json({
    success: true,
    user: { id: user.id, solanaPubkey: user.solanaPubkey, displayName: user.displayName },
    token,
  });
});

// ─── Auth middleware (exported) ────────────────────────────────────────────

export async function getUser(c: { env: { JWT_SECRET?: string }; req: { header: (n: string) => string | undefined } }) {
  const token = getCookie(c as any, "srpnt_token") ?? c.req.header("Authorization")?.replace("Bearer ", "");
  if (!token) return null;

  try {
    const secret = getSecret(c);
    const { payload } = await jose.jwtVerify(token, secret);
    return payload.sub as string;
  } catch {
    return null;
  }
}

// ─── POST /auth/agent-wallet ──────────────────────────────────────────────────

auth.post("/agent-wallet", async (c) => {
  const userId = await getUser(c);
  if (!userId) return c.json({ error: "Unauthorized" }, 401);

  try {
    const { pubkey, encryptedKeypair } = generateAgentKeypair();

    return c.json({
      success: true,
      agentPubkey: pubkey,
      encryptedKeypair,
    });
  } catch (err: any) {
    console.error("[auth] agent-wallet generation error:", err);
    return c.json({ error: "Failed to generate agent wallet", details: err.message }, 500);
  }
});

// ─── POST /auth/privy/sync ────────────────────────────────────────────────

const privySyncSchema = z.object({
  accessToken: z.string().min(1),
  privyUserId: z.string().min(1),
  email: z.string().nullable().optional(),
  solanaAddress: z.string().nullable().optional(),
});

auth.post("/privy/sync", zValidator("json", privySyncSchema), async (c) => {
  const { accessToken, privyUserId, email, solanaAddress } = c.req.valid("json");

  // Verify the Privy access token
  const appId = c.env.PRIVY_APP_ID || process.env.PRIVY_APP_ID;
  const appSecret = c.env.PRIVY_APP_SECRET || process.env.PRIVY_APP_SECRET;

  if (!appId || !appSecret || appId === "demo") {
    // Dev mode: trust the request if no Privy creds configured
    let user = await prisma.user.findFirst({
      where: { id: `privy_${privyUserId}` },
    });

    if (!user) {
      user = await prisma.user.create({
        data: {
          id: `privy_${privyUserId}`,
          solanaPubkey: solanaAddress ?? `pending_${crypto.randomUUID()}`,
          displayName: email ?? null,
          privyWalletId: null,
        },
      });
    } else if ((solanaAddress && user.solanaPubkey.startsWith("pending_")) || (solanaAddress && user.solanaPubkey !== solanaAddress)) {
      user = await prisma.user.update({
        where: { id: user.id },
        data: {
          solanaPubkey: solanaAddress,
          displayName: email ?? user.displayName,
        },
      });
    }

    const secret = getSecret(c);
    const token = await new jose.SignJWT({
      sub: user.id,
      privyUserId,
      type: "privy",
    })
      .setProtectedHeader({ alg: "HS256" })
      .setIssuedAt()
      .setExpirationTime("30d")
      .sign(secret);

    setCookie(c, "srpnt_token", token, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "Lax",
      maxAge: 30 * 24 * 60 * 60,
      path: "/",
    });

    return c.json({
      success: true,
      user: {
        id: user.id,
        solanaPubkey: user.solanaPubkey,
        displayName: user.displayName,
      },
      token,
    });
  }

  // Production: verify with Privy Server SDK
  try {
    const { PrivyClient } = await import("@privy-io/server-auth");
    const privy = new PrivyClient(appId, appSecret);
    const claims = await privy.verifyAuthToken(accessToken);

    if (!claims || claims.userId !== privyUserId) {
      return c.json({ error: "Invalid Privy token" }, 401);
    }
  } catch (err) {
    console.error("[auth] Privy token verification failed:", err);
    return c.json({ error: "Invalid Privy token" }, 401);
  }

  // Upsert user
  const user = await prisma.user.upsert({
    where: { id: `privy_${privyUserId}` },
    update: {
      solanaPubkey: solanaAddress ?? undefined,
      displayName: email ?? undefined,
    },
    create: {
      id: `privy_${privyUserId}`,
      solanaPubkey: solanaAddress ?? `pending_${crypto.randomUUID()}`,
      displayName: email ?? null,
    },
  });

  const secret = getSecret(c);
  const token = await new jose.SignJWT({
    sub: user.id,
    privyUserId,
    type: "privy",
  })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime("30d")
    .sign(secret);

  setCookie(c, "srpnt_token", token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "Lax",
    maxAge: 30 * 24 * 60 * 60,
    path: "/",
  });

  return c.json({
    success: true,
    user: {
      id: user.id,
      solanaPubkey: user.solanaPubkey,
      displayName: user.displayName,
    },
    token,
  });
});

// ─── POST /auth/logout ──────────────────────────────────────────────────────

auth.post("/logout", (c) => {
  deleteCookie(c, "srpnt_token");
  return c.json({ success: true });
});

// ─── GET /auth/me ────────────────────────────────────────────────────────────

auth.get("/me", async (c) => {
  const userId = await getUser(c);
  if (!userId) {
    return c.json({ authenticated: false });
  }

  const user = await prisma.user.findUnique({ where: { id: userId } });
  if (!user) {
    deleteCookie(c, "srpnt_token");
    return c.json({ authenticated: false });
  }

  return c.json({
    authenticated: true,
    user: {
      id: user.id,
      solanaPubkey: user.solanaPubkey,
      displayName: user.displayName,
    },
  });
});

export const authRoutes = auth;