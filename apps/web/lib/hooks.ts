import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { agentsApi, configApi, marketsApi, perpsApi, type AgentResponse, type TradeResponse } from "@/lib/api";
import { useAuthStore } from "@/lib/auth";

// ─── Agents ────────────────────────────────────────────────────────────────

export function useAgents() {
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  return useQuery({
    queryKey: ["agents"],
    queryFn: async () => {
      const res = await agentsApi.list();
      return res.agents;
    },
    enabled: isAuthenticated,
  });
}

export function useAgent(id: string) {
  return useQuery({
    queryKey: ["agents", id],
    queryFn: async () => {
      const res = await agentsApi.get(id);
      return res.agent;
    },
    enabled: !!id,
  });
}

export function useAgentTrades(id: string, limit = 20, offset = 0) {
  return useQuery({
    queryKey: ["agents", id, "trades", { limit, offset }],
    queryFn: async () => {
      const res = await agentsApi.trades(id, limit, offset);
      return res;
    },
    enabled: !!id,
  });
}

export function useAgentPerformance(id: string) {
  return useQuery({
    queryKey: ["agents", id, "performance"],
    queryFn: async () => await agentsApi.performance(id),
    enabled: !!id,
  });
}

export function useAgentRiskStatus(id: string) {
  return useQuery({
    queryKey: ["agents", id, "risk-status"],
    queryFn: async () => await agentsApi.riskStatus(id),
    enabled: !!id,
  });
}

export function usePaperReadiness(id: string) {
  return useQuery({
    queryKey: ["agents", id, "paper-readiness"],
    queryFn: async () => await agentsApi.paperReadiness(id),
    enabled: !!id,
  });
}

// ─── Agent mutations ────────────────────────────────────────────────────────

export function useCreateAgent() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (data: Record<string, unknown>) => agentsApi.create(data),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["agents"] });
    },
  });
}

export function useUpdateAgent(id: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (data: Record<string, unknown>) => agentsApi.update(id, data),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["agents", id] });
    },
  });
}

export function useDeleteAgent() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => agentsApi.delete(id),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["agents"] });
    },
  });
}

export function useStartAgent(id: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => agentsApi.start(id),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["agents", id] });
    },
  });
}

export function useStopAgent(id: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => agentsApi.stop(id),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["agents", id] });
    },
  });
}

export function usePauseAgent(id: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => agentsApi.pause(id),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["agents", id] });
    },
  });
}

export function useChangeAgentMode(id: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (mode: string) => agentsApi.changeMode(id, mode),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["agents", id] });
    },
  });
}

// ─── Config ────────────────────────────────────────────────────────────────

export function useLlmConfig() {
  return useQuery({
    queryKey: ["config", "llm"],
    queryFn: async () => await configApi.getLlm(),
  });
}

export function useSaveLlmConfig() {
  return useMutation({
    mutationFn: ({ provider, apiKey, model }: { provider: string; apiKey: string; model?: string }) =>
      configApi.saveLlm(provider, apiKey, model),
  });
}

export function useSaveHostingConfig() {
  return useMutation({
    mutationFn: ({ provider, apiKey }: { provider: string; apiKey?: string }) =>
      configApi.saveHosting(provider, apiKey),
  });
}

export function useTelegramStatus() {
  return useQuery({
    queryKey: ["config", "telegram"],
    queryFn: async () => await configApi.telegramStatus(),
  });
}

export function useTelegramPair() {
  return useMutation({
    mutationFn: () => configApi.telegramPair(),
  });
}

export function useTelegramDisconnect() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => configApi.telegramDisconnect(),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["config", "telegram"] });
    },
  });
}

// ─── Markets ──────────────────────────────────────────────────────────────────

export function useMarkets() {
  return useQuery({
    queryKey: ["markets"],
    queryFn: async () => {
      const res = await marketsApi.list();
      return res.markets;
    },
    refetchInterval: 30_000,
  });
}

export function useMarket(symbol: string) {
  return useQuery({
    queryKey: ["markets", symbol],
    queryFn: async () => {
      const res = await marketsApi.get(symbol);
      return res.market;
    },
    enabled: !!symbol,
    refetchInterval: 30_000,
  });
}

// ─── Perps ────────────────────────────────────────────────────────────────────

export function usePerpsPositions(agentId: string) {
  return useQuery({
    queryKey: ["perps", "positions", agentId],
    queryFn: async () => await perpsApi.getPositions(agentId),
    enabled: !!agentId,
    refetchInterval: 15_000,
  });
}

export function usePlaceOrder() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (data: {
      agentId: string;
      market: string;
      side: "LONG" | "SHORT";
      sizeUsd: number;
      leverage: number;
      orderType?: "MARKET" | "LIMIT";
      limitPrice?: number;
      slippageBps?: number;
    }) => perpsApi.placeOrder(data),
    onSuccess: (_data, variables) => {
      qc.invalidateQueries({ queryKey: ["perps", "positions", variables.agentId] });
      qc.invalidateQueries({ queryKey: ["agents", variables.agentId] });
      qc.invalidateQueries({ queryKey: ["agents", variables.agentId, "trades"] });
    },
  });
}

export function useClosePosition() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (data: { agentId: string; market: string; sizePct?: number }) =>
      perpsApi.closePosition(data),
    onSuccess: (_data, variables) => {
      qc.invalidateQueries({ queryKey: ["perps", "positions", variables.agentId] });
      qc.invalidateQueries({ queryKey: ["agents", variables.agentId] });
      qc.invalidateQueries({ queryKey: ["agents", variables.agentId, "trades"] });
    },
  });
}

export function useWithdraw() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (data: { agentId: string; amountUsd: number; toAddress: string }) =>
      perpsApi.withdraw(data),
    onSuccess: (_data, variables) => {
      qc.invalidateQueries({ queryKey: ["agents", variables.agentId] });
      qc.invalidateQueries({ queryKey: ["perps", "positions", variables.agentId] });
    },
  });
}