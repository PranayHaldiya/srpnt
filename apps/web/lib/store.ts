import { create } from "zustand";
import { persist } from "zustand/middleware";
import type { Persona, RiskLimits } from "@/lib/types";

interface ConfigStore {
  llmConfig: { provider: string; apiKey: string; model: string } | null;
  hostingProvider: string | null;
  hostingApiKey: string | null;
  telegramPaired: boolean;
  telegramChatId: string | null;

  setLlmConfig: (config: { provider: string; apiKey: string; model: string }) => void;
  setHostingConfig: (provider: string, apiKey: string) => void;
  setTelegramPairing: (chatId: string) => void;
}

export const useConfigStore = create<ConfigStore>()(
  persist(
    (set) => ({
      llmConfig: null,
      hostingProvider: null,
      hostingApiKey: null,
      telegramPaired: false,
      telegramChatId: null,

      setLlmConfig: (config) => set({ llmConfig: config }),
      setHostingConfig: (provider, apiKey) =>
        set({ hostingProvider: provider, hostingApiKey: apiKey }),
      setTelegramPairing: (chatId) =>
        set({ telegramPaired: true, telegramChatId: chatId }),
    }),
    {
      name: "srpnt-config",
    }
  )
);

interface CreateAgentState {
  step: number;
  name: string;
  persona: Persona;
  systemPrompt: string;
  riskLimits: Partial<RiskLimits>;
  llmProvider: string;
  llmModel: string;
  hostingProvider: string;
  visibility: "private" | "unlisted" | "public";
  markets: string[];

  setStep: (step: number) => void;
  setName: (name: string) => void;
  setPersona: (persona: Persona) => void;
  setSystemPrompt: (prompt: string) => void;
  setRiskLimits: (limits: Partial<RiskLimits>) => void;
  setLlmProvider: (provider: string) => void;
  setLlmModel: (model: string) => void;
  setHostingProvider: (provider: string) => void;
  setVisibility: (visibility: "private" | "unlisted" | "public") => void;
  setMarkets: (markets: string[]) => void;
  reset: () => void;
}

const defaultCreateState = {
  step: 1,
  name: "",
  persona: "degen" as Persona,
  systemPrompt: "",
  riskLimits: {},
  llmProvider: "openai",
  llmModel: "gpt-4o",
  hostingProvider: "local",
  visibility: "private" as const,
  markets: ["SOL-PERP", "BTC-PERP", "ETH-PERP"],
};

export const useCreateAgentStore = create<CreateAgentState>()((set) => ({
  ...defaultCreateState,

  setStep: (step) => set({ step }),
  setName: (name) => set({ name }),
  setPersona: (persona) => set({ persona }),
  setSystemPrompt: (systemPrompt) => set({ systemPrompt }),
  setRiskLimits: (riskLimits) => set((state) => ({ riskLimits: { ...state.riskLimits, ...riskLimits } })),
  setLlmProvider: (llmProvider) => set({ llmProvider }),
  setLlmModel: (llmModel) => set({ llmModel }),
  setHostingProvider: (hostingProvider) => set({ hostingProvider }),
  setVisibility: (visibility) => set({ visibility }),
  setMarkets: (markets) => set({ markets }),
  reset: () => set(defaultCreateState),
}));
