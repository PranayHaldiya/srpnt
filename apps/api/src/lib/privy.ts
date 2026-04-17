import { PrivyClient } from "@privy-io/server-auth";

type PrivyEnv = {
  PRIVY_APP_ID: string;
  PRIVY_APP_SECRET: string;
  PRIVY_AUTHORIZATION_KEY?: string;
};

let _client: PrivyClient | null = null;

function getClient(env: PrivyEnv): PrivyClient | null {
  const appId = env.PRIVY_APP_ID || process.env.PRIVY_APP_ID;
  const appSecret = env.PRIVY_APP_SECRET || process.env.PRIVY_APP_SECRET;
  const authKey = env.PRIVY_AUTHORIZATION_KEY || process.env.PRIVY_AUTHORIZATION_KEY;

  if (!appId || !appSecret || appId === "demo") {
    return null;
  }

  if (!_client) {
    _client = new PrivyClient(appId, appSecret, {
      walletApi: authKey ? { authorizationPrivateKey: authKey } : undefined,
    });
  }
  return _client;
}

export async function createEmbeddedSolanaWallet(
  privyUserId: string,
  env: PrivyEnv
): Promise<{ walletId: string; address: string } | null> {
  const client = getClient(env);
  if (!client) return null;

  try {
    const wallet = await client.walletApi.createWallet({
      chainType: "solana" as const,
    });

    return {
      walletId: wallet.id,
      address: wallet.address,
    };
  } catch (err) {
    console.error("[privy] createEmbeddedSolanaWallet error:", err);
    return null;
  }
}

export async function getWalletAddress(
  walletId: string,
  env: PrivyEnv
): Promise<string | null> {
  const client = getClient(env);
  if (!client) return null;

  try {
    const wallet = await client.walletApi.getWallet({ id: walletId });
    return wallet?.address ?? null;
  } catch (err) {
    console.error("[privy] getWalletAddress error:", err);
    return null;
  }
}
