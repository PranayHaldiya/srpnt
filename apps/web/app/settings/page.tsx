"use client";

import { useState } from "react";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { useSaveLlmConfig, useTelegramPair, useTelegramStatus, useSaveHostingConfig, useTelegramDisconnect } from "@/lib/hooks";
import { useAuth } from "@/lib/auth";
import { cn } from "@/lib/utils";
import { Check, Shield, Unplug } from "lucide-react";

const LLM_PROVIDERS = [
  { value: "openai", label: "OpenAI", description: "GPT-4o, o1, o4-mini" },
  { value: "anthropic", label: "Anthropic", description: "Claude 3.5/4 Sonnet" },
  { value: "openrouter", label: "OpenRouter", description: "200+ models" },
  { value: "deepseek", label: "DeepSeek", description: "Cost-effective" },
  { value: "custom", label: "Custom", description: "OpenAI-compatible" },
];

const HOSTING_PROVIDERS = [
  { value: "local", label: "Self-hosted", description: "Docker on local machine" },
  { value: "railway", label: "Railway", description: "Cloud deployment" },
  { value: "helius", label: "Helius", description: "Solana-native" },
];

export default function SettingsPage() {
  const { isAuthenticated, solanaPubkey } = useAuth();
  const saveLlm = useSaveLlmConfig();
  const saveHosting = useSaveHostingConfig();
  const telegramStatus = useTelegramStatus();
  const telegramPair = useTelegramPair();
  const telegramDisconnect = useTelegramDisconnect();

  const [tab, setTab] = useState<"llm" | "hosting" | "telegram" | "wallet">("llm");
  const [llmProvider, setLlmProvider] = useState("openai");
  const [llmApiKey, setLlmApiKey] = useState("");
  const [llmModel, setLlmModel] = useState("gpt-4o");
  const [hosting, setHosting] = useState("local");
  const [telegramCode, setTelegramCode] = useState("");
  const [saveSuccess, setSaveSuccess] = useState(false);

  const handleSaveLlm = () => {
    saveLlm.mutate({ provider: llmProvider, apiKey: llmApiKey, model: llmModel }, {
      onSuccess: () => setSaveSuccess(true),
    });
  };

  const handleTelegramPair = () => {
    telegramPair.mutate(undefined, {
      onSuccess: (data) => setTelegramCode(data.code),
    });
  };

  const tabs = [
    { id: "llm" as const, label: "LLM" },
    { id: "hosting" as const, label: "Hosting" },
    { id: "telegram" as const, label: "Telegram" },
    { id: "wallet" as const, label: "Wallet" },
  ];

  if (!isAuthenticated) {
    return (
      <div className="mx-auto max-w-5xl px-6 py-10 flex flex-col items-center justify-center min-h-[50vh]">
        <p className="text-sm text-muted-foreground">Connect your wallet to view settings.</p>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-5xl px-6 py-10 space-y-8">
      <div>
        <h1 className="text-xl font-semibold text-foreground tracking-tight">Settings</h1>
        <p className="text-sm text-muted-foreground mt-0.5">Configure your LLM, hosting, and wallet</p>
      </div>

      <div className="flex items-center gap-1 border-b border-border">
        {tabs.map((t) => (
          <button
            key={t.id}
            onClick={() => setTab(t.id)}
            className={cn(
              "px-3 py-2.5 text-sm transition-colors border-b-2 -mb-px",
              tab === t.id ? "border-foreground text-foreground font-medium" : "border-transparent text-muted-foreground hover:text-foreground"
            )}
          >
            {t.label}
          </button>
        ))}
      </div>

      <div className="max-w-xl">
        {tab === "llm" && (
          <Card>
            <CardHeader>
              <CardTitle>Language Model</CardTitle>
              <CardDescription>Your API key is encrypted and never leaves our servers.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <Select label="Provider" value={llmProvider} onChange={setLlmProvider} options={LLM_PROVIDERS.map((p) => ({ value: p.value, label: p.label, description: p.description }))} />
              <Input label="API Key" type="password" value={llmApiKey} onChange={(e) => setLlmApiKey(e.target.value)} placeholder="sk-..." className="font-mono" />
              <Input label="Model" value={llmModel} onChange={(e) => setLlmModel(e.target.value)} placeholder="gpt-4o" />
              <div className="flex items-center gap-3">
                <Button onClick={handleSaveLlm} disabled={saveLlm.isPending}>
                  {saveLlm.isPending ? "Saving..." : "Save"}
                </Button>
                {saveSuccess && <span className="text-xs text-success flex items-center gap-1"><Check className="h-3 w-3" />Saved</span>}
              </div>
            </CardContent>
          </Card>
        )}

        {tab === "hosting" && (
          <Card>
            <CardHeader>
              <CardTitle>Agent Hosting</CardTitle>
              <CardDescription>Choose where your agent runtime is deployed.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-2">
              {HOSTING_PROVIDERS.map((opt) => (
                <button
                  key={opt.value}
                  onClick={() => setHosting(opt.value)}
                  className={cn(
                    "w-full text-left p-4 rounded-md border transition-colors",
                    hosting === opt.value ? "border-foreground/30 bg-accent" : "border-border hover:border-foreground/20"
                  )}
                >
                  <div className="flex items-center gap-3">
                    <div className={cn("flex h-4 w-4 items-center justify-center rounded-full border", hosting === opt.value ? "border-foreground" : "border-border")}>
                      {hosting === opt.value && <div className="h-1.5 w-1.5 rounded-full bg-foreground" />}
                    </div>
                    <div>
                      <p className="text-sm font-medium text-foreground">{opt.label}</p>
                      <p className="text-xs text-muted-foreground">{opt.description}</p>
                    </div>
                  </div>
                </button>
              ))}
            </CardContent>
          </Card>
        )}

        {tab === "telegram" && (
          <Card>
            <CardHeader>
              <CardTitle>Telegram Notifications</CardTitle>
              <CardDescription>Connect Telegram to receive trade alerts.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              {telegramStatus.data?.paired ? (
                <div className="flex items-center gap-2 p-3 rounded-md border border-border bg-secondary/50">
                  <Check className="h-4 w-4 text-success" />
                  <span className="text-sm text-foreground">Connected</span>
                   <Button variant="outline" size="sm" className="ml-auto" onClick={() => telegramDisconnect.mutate()} disabled={telegramDisconnect.isPending}>
                     <Unplug className="h-3 w-3" /> Disconnect
                   </Button>
                </div>
              ) : (
                <>
                  <div className="p-4 rounded-md border border-border bg-secondary/50 text-xs text-muted-foreground">
                    <ol className="list-decimal list-inside space-y-1">
                      <li>Open Telegram and search for @SRPNTBot</li>
                      <li>Send /start to the bot</li>
                      <li>Enter the pairing code below</li>
                    </ol>
                  </div>
                  {telegramCode ? (
                    <div className="p-4 rounded-md border border-foreground/20 bg-accent text-center">
                      <p className="text-sm text-muted-foreground mb-1">Your pairing code:</p>
                      <p className="text-2xl font-mono font-bold text-foreground tracking-widest">{telegramCode}</p>
                      <p className="text-xs text-muted-foreground mt-2">This code expires in 5 minutes</p>
                    </div>
                  ) : (
                    <Button onClick={handleTelegramPair} disabled={telegramPair.isPending}>
                      {telegramPair.isPending ? "Generating..." : "Get Pairing Code"}
                    </Button>
                  )}
                </>
              )}
            </CardContent>
          </Card>
        )}

        {tab === "wallet" && (
          <Card>
            <CardHeader>
              <CardTitle>Connected Wallet</CardTitle>
              <CardDescription>Your primary Solana wallet for authentication.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="flex items-center gap-3 p-3 rounded-md border border-border">
                <Shield className="h-4 w-4 text-muted-foreground" />
                <div>
                  <p className="text-sm font-mono text-foreground">
                    {solanaPubkey ? `${solanaPubkey.slice(0, 4)}...${solanaPubkey.slice(-4)}` : "Not connected"}
                  </p>
                  <p className="text-xs text-muted-foreground">Solana Wallet</p>
                </div>
              </div>
              <p className="text-xs text-muted-foreground">Each agent gets its own encrypted Solana keypair. You fund agents by sending USDC to their wallet address.</p>
            </CardContent>
          </Card>
        )}
      </div>
    </div>
  );
}