const API_BASE = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000";

// Token stored in memory + localStorage so it survives page reloads.
// The API also sets an httpOnly cookie, but cross-origin (port 3000 → 4000)
// cookies are unreliable with SameSite=Lax, so we use the Authorization header.
let _token: string | null = null;

export function setToken(token: string | null) {
  _token = token;
  if (token) {
    try { localStorage.setItem("srpnt_token", token); } catch {}
  } else {
    try { localStorage.removeItem("srpnt_token"); } catch {}
  }
}

export function getToken(): string | null {
  if (_token) return _token;
  try {
    _token = localStorage.getItem("srpnt_token");
  } catch {}
  return _token;
}

class ApiError extends Error {
  status: number;
  body: unknown;

  constructor(status: number, body: unknown) {
    super(`API error ${status}`);
    this.status = status;
    this.body = body;
  }
}

async function request<T>(
  path: string,
  options: RequestInit = {}
): Promise<T> {
  const token = getToken();
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    ...(options.headers as Record<string, string>),
  };
  if (token) {
    headers["Authorization"] = `Bearer ${token}`;
  }

  const res = await fetch(`${API_BASE}${path}`, {
    ...options,
    credentials: "include",
    headers,
  });

  if (!res.ok) {
    const body = await res.json().catch(() => null);
    throw new ApiError(res.status, body);
  }

  return res.json();
}

// ─── Auth ──────────────────────────────────────────────────────────────────

export interface PrivySyncResponse {
  success: boolean;
  user: {
    id: string;
    solanaPubkey: string | null;
    displayName: string | null;
  };
  token: string;
}

export interface ChallengeResponse {
  message: string;
  nonce: string;
  domain: string;
}

export interface VerifyResponse {
  success: boolean;
  user: {
    id: string;
    solanaPubkey: string;
    displayName: string | null;
  };
  token: string;
}

export interface MeResponse {
  authenticated: boolean;
  user?: {
    id: string;
    solanaPubkey: string;
    displayName: string | null;
  };
}

export const authApi = {
  privySync: (
    accessToken: string,
    privyUserId: string,
    email: string | null,
    solanaAddress: string | null
  ) =>
    request<PrivySyncResponse>("/auth/privy/sync", {
      method: "POST",
      body: JSON.stringify({ accessToken, privyUserId, email, solanaAddress }),
    }),

  challenge: (walletAddress: string) =>
    request<ChallengeResponse>(
      `/auth/siws/challenge?walletAddress=${encodeURIComponent(walletAddress)}`
    ),

  verify: (walletAddress: string, signature: string | number[], message: string, nonce: string) =>
    request<VerifyResponse>("/auth/siws/verify", {
      method: "POST",
      body: JSON.stringify({ walletAddress, signature, message, nonce }),
    }),

  me: () => request<MeResponse>("/auth/me"),

  logout: () =>
    request<{ success: boolean }>("/auth/logout", { method: "POST" }),

  generateAgentWallet: () =>
    request<{ success: boolean; agentPubkey: string; encryptedKeypair: string }>("/auth/agent-wallet", {
      method: "POST",
    }),
};

// ─── Agents ────────────────────────────────────────────────────────────────

export interface AgentResponse {
  id: string;
  name: string;
  persona: string;
  systemPrompt?: string;
  visibility: string;
  mode: string;
  status: string;
  riskLimits: Record<string, unknown>;
  llmProvider: string;
  llmModel: string;
  totalPnl: number;
  winRate: number;
  sharpeRatio: number | null;
  maxDrawdown: number;
  agentPubkey?: string;
  totalTrades: number;
  paperStartDate?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface TradeResponse {
  id: string;
  agentId: string;
  mode: string;
  market: string;
  side: string;
  orderType: string;
  sizeUsd: number;
  leverage: number;
  entryPrice: number;
  exitPrice: number | null;
  realizedPnl: number | null;
  fees: number;
  status: string;
  createdAt: string;
  closedAt: string | null;
}

export const agentsApi = {
  list: () => request<{ agents: AgentResponse[] }>("/agents"),

  get: (id: string) => request<{ agent: AgentResponse }>(`/agents/${id}`),

  create: (data: Record<string, unknown>) =>
    request<{ agent: AgentResponse }>("/agents", {
      method: "POST",
      body: JSON.stringify(data),
    }),

  update: (id: string, data: Record<string, unknown>) =>
    request<{ agent: AgentResponse }>(`/agents/${id}`, {
      method: "PATCH",
      body: JSON.stringify(data),
    }),

  delete: (id: string) =>
    request<{ success: boolean }>(`/agents/${id}`, { method: "DELETE" }),

  start: (id: string) =>
    request<{ success: boolean; status: string }>(`/agents/${id}/start`, {
      method: "POST",
    }),

  stop: (id: string) =>
    request<{ success: boolean; status: string }>(`/agents/${id}/stop`, {
      method: "POST",
    }),

  pause: (id: string) =>
    request<{ success: boolean; status: string }>(`/agents/${id}/pause`, {
      method: "POST",
    }),

  changeMode: (id: string, mode: string) =>
    request<{ success: boolean; mode: string }>(`/agents/${id}/mode`, {
      method: "PATCH",
      body: JSON.stringify({ mode }),
    }),

  trades: (id: string, limit = 20, offset = 0) =>
    request<{ trades: TradeResponse[]; pagination: { limit: number; offset: number; total: number } }>(
      `/agents/${id}/trades?limit=${limit}&offset=${offset}`
    ),

  performance: (id: string) =>
    request<{ performance: Record<string, unknown>; history: Record<string, unknown>[] }>(
      `/agents/${id}/performance`
    ),

  riskStatus: (id: string) =>
    request<{ riskStatus: Record<string, unknown> }>(`/agents/${id}/risk-status`),

  paperReadiness: (id: string) =>
    request<{ ready: boolean; checks: Record<string, unknown> }>(`/agents/${id}/paper-readiness`),
};

// ─── Config ──────────────────────────────────────────────────────────────────

export const configApi = {
  saveLlm: (provider: string, apiKey: string, model?: string) =>
    request<{ success: boolean }>("/config/llm", {
      method: "PUT",
      body: JSON.stringify({ provider, apiKey, model }),
    }),

  getLlm: () => request<{ configs: Record<string, string>[] }>("/config/llm"),

  saveHosting: (provider: string, apiKey?: string) =>
    request<{ success: boolean }>("/config/hosting", {
      method: "PUT",
      body: JSON.stringify({ provider, apiKey }),
    }),

  telegramPair: () =>
    request<{ code: string; expiresAt: string; instructions: string }>("/config/telegram/pair", {
      method: "POST",
    }),

  telegramStatus: () =>
    request<{ paired: boolean; chatId: string | null; username: string | null }>(
      "/config/telegram/status"
    ),

  telegramDisconnect: () =>
    request<{ success: boolean }>("/config/telegram/disconnect", {
      method: "POST",
    }),
};

// ─── Markets ──────────────────────────────────────────────────────────────────

export const marketsApi = {
  list: () => request<{ markets: Record<string, unknown>[] }>("/markets"),
  get: (symbol: string) => request<{ market: Record<string, unknown> }>(`/markets/${symbol}`),
};

// ─── Perps ────────────────────────────────────────────────────────────────────

export const perpsApi = {
  placeOrder: (data: {
    agentId: string;
    market: string;
    side: "LONG" | "SHORT";
    sizeUsd: number;
    leverage: number;
    orderType?: "MARKET" | "LIMIT";
    limitPrice?: number;
    slippageBps?: number;
  }) =>
    request<{
      status: string;
      txSignature?: string;
      tradeId?: string;
      message?: string;
    }>("/perps/place-order", {
      method: "POST",
      body: JSON.stringify(data),
    }),

  closePosition: (data: { agentId: string; market: string; sizePct?: number }) =>
    request<{
      status: string;
      txSignature?: string;
      tradeId?: string;
    }>("/perps/close-position", {
      method: "POST",
      body: JSON.stringify(data),
    }),

  getPositions: (agentId: string) =>
    request<{
      positions: Array<{
        id: string;
        market: string;
        side: string;
        sizeUsd: number;
        leverage: number;
        entryPrice: number;
        margin: number;
        jupiterTxSignature?: string;
        createdAt: string;
      }>;
    }>(`/perps/positions/${agentId}`),

  withdraw: (data: { agentId: string; amountUsd: number; toAddress: string }) =>
    request<{
      status: string;
      txSignature?: string;
      amountUsd: number;
      toAddress: string;
    }>("/perps/withdraw", {
      method: "POST",
      body: JSON.stringify(data),
    }),
};

export { ApiError };