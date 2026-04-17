"use client";

import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Slider } from "@/components/ui/slider";
import { Select } from "@/components/ui/select";
import { useCreateAgentStore } from "@/lib/store";
import { useCreateAgent as useCreateAgentMutation } from "@/lib/hooks";
import { PERSONA_TEMPLATES, JUPITER_MARKETS, type Persona } from "@/lib/types";
import { cn } from "@/components/ui/button";
import { ArrowLeft, ArrowRight, Check, Loader2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";

const steps = [
  { number: 1, title: "Persona" },
  { number: 2, title: "Strategy" },
  { number: 3, title: "Risk" },
  { number: 4, title: "Markets" },
  { number: 5, title: "Config" },
  { number: 6, title: "Review" },
];

const LLM_PROVIDERS = [
  { value: "openai", label: "OpenAI", description: "GPT-4o, o1, o4-mini" },
  { value: "anthropic", label: "Anthropic", description: "Claude 3.5/4 Sonnet, Opus" },
  { value: "openrouter", label: "OpenRouter", description: "200+ models, best flexibility" },
  { value: "deepseek", label: "DeepSeek", description: "Cost-effective reasoning" },
  { value: "custom", label: "Custom Endpoint", description: "Any OpenAI-compatible API" },
];

const HOSTING_OPTIONS = [
  { value: "local", label: "Self-hosted (Local)", description: "Run on your machine via Docker" },
  { value: "railway", label: "Railway", description: "Cloud deployment, auto-scaling" },
  { value: "helius", label: "Helius Node Engine", description: "Solana-native hosting" },
];

const VISIBILITY_OPTIONS = [
  { value: "private", label: "Private", description: "Only you can see this agent" },
  { value: "unlisted", label: "Unlisted", description: "Accessible via direct link only" },
];

function PersonaCard({
  persona,
  selected,
  onClick,
}: {
  persona: Persona;
  selected: boolean;
  onClick: () => void;
}) {
  const template = PERSONA_TEMPLATES[persona];

  return (
    <button
      onClick={onClick}
      className={cn(
        "w-full text-left p-4 rounded-lg border transition-all duration-150",
        selected
          ? "border-foreground bg-foreground/5"
          : "border-border bg-background hover:border-foreground/20"
      )}
    >
      <div className="flex items-center justify-between mb-1.5">
        <div className="flex items-center gap-2">
          <Badge variant={persona}>{template.name}</Badge>
          <span className="text-sm text-muted-foreground">{template.description}</span>
        </div>
        {selected && (
          <div className="flex h-4 w-4 items-center justify-center rounded-full bg-foreground">
            <Check className="h-3 w-3 text-background" />
          </div>
        )}
      </div>
      <div className="flex flex-wrap gap-1.5 mt-3">
        {Object.entries(template.defaultRiskLimits).map(([key, value]) => (
          <span
            key={key}
            className="text-[10px] font-mono tabular-nums px-1.5 py-0.5 rounded bg-secondary text-secondary-foreground"
          >
            {String(key).replace(/([A-Z])/g, " $1").trim()}: {String(value)}
          </span>
        ))}
      </div>
    </button>
  );
}

function StepIndicator({ currentStep }: { currentStep: number }) {
  return (
    <div className="flex items-center gap-1">
      {steps.map((step, i) => (
        <div key={step.number} className="flex items-center">
          <button
            onClick={() => {}}
            className={cn(
              "px-3 py-1.5 rounded-md text-xs font-medium transition-colors",
              currentStep === step.number
                ? "bg-foreground text-background"
                : currentStep > step.number
                ? "text-foreground"
                : "text-muted-foreground hover:text-foreground"
            )}
          >
            {currentStep > step.number ? (
              <Check className="h-3 w-3" />
            ) : (
              step.title
            )}
          </button>
          {i < steps.length - 1 && (
            <div className={cn("w-6 h-px mx-1", currentStep > step.number ? "bg-foreground" : "bg-border")} />
          )}
        </div>
      ))}
    </div>
  );
}

export default function NewAgentPage() {
  const router = useRouter();
  const store = useCreateAgentStore();
  const createMutation = useCreateAgentMutation();
  const [llmApiKey, setLlmApiKey] = useState("");
  const [hostingApiKey, setHostingApiKey] = useState("");
  const {
    step,
    name,
    persona,
    systemPrompt,
    riskLimits,
    llmProvider,
    llmModel,
    hostingProvider,
    visibility,
    markets,
    setStep,
    setName,
    setPersona,
    setSystemPrompt,
    setRiskLimits,
    setLlmProvider,
    setLlmModel,
    setHostingProvider,
    setVisibility,
    setMarkets,
    reset,
  } = store;

  const template = PERSONA_TEMPLATES[persona];

  const handlePersonaSelect = (p: Persona) => {
    setPersona(p);
    if (!systemPrompt || systemPrompt === template.defaultSystemPrompt) {
      setSystemPrompt(PERSONA_TEMPLATES[p].defaultSystemPrompt);
    }
    const templateLimits = PERSONA_TEMPLATES[p].defaultRiskLimits;
    setRiskLimits(templateLimits);
  };

  const handleNext = () => {
    if (step < 6) setStep(step + 1);
  };

  const handleBack = () => {
    if (step > 1) setStep(step - 1);
  };

  const handleDeploy = async () => {
    if (!name.trim()) return;

    try {
      await createMutation.mutateAsync({
        name,
        persona: persona.toUpperCase(),
        systemPrompt: systemPrompt || template.defaultSystemPrompt,
        visibility: visibility.toUpperCase(),
        mode: "PAPER",
        riskLimits: {
          maxPositionPct: riskLimits.maxPositionPct || 5,
          maxLeverage: riskLimits.maxLeverage || 10,
          dailyDrawdownPct: riskLimits.dailyDrawdownPct || 20,
          maxOpenPositions: riskLimits.maxOpenPositions || 3,
          maxOrderSizeUsd: riskLimits.maxOrderSizeUsd || 5000,
          cooldownAfterLossMin: riskLimits.cooldownAfterLossMin || 15,
          allowedMarkets: markets,
          ...(riskLimits.weeklyDrawdownPct ? { weeklyDrawdownPct: riskLimits.weeklyDrawdownPct } : {}),
        },
        llmProvider,
        llmApiKeyEncrypted: llmApiKey,
        llmModel,
        hostingProvider: hostingProvider.toUpperCase(),
        hostingApiKeyEncrypted: hostingApiKey || undefined,
      });
      reset();
      setLlmApiKey("");
      setHostingApiKey("");
      router.push("/agents");
    } catch (err) {
      console.error("Failed to create agent:", err);
    }
  };

  const toggleMarket = (market: string) => {
    if (markets.includes(market)) {
      setMarkets(markets.filter((m) => m !== market));
    } else {
      setMarkets([...markets, market]);
    }
  };

  return (
    <div className="mx-auto max-w-5xl px-6 py-10 space-y-8">
      {/* Page header */}
      <div>
        <Link
          href="/agents"
          className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground transition-colors mb-4"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Back to Agents
        </Link>
        <h1 className="text-xl font-semibold text-foreground tracking-tight">
          Deploy New Agent
        </h1>
        <p className="text-sm text-muted-foreground mt-1">
          Set up an AI agent to trade perps on Solana 24/7
        </p>
      </div>

      <StepIndicator currentStep={step} />

      {/* STEP 1: Persona */}
      {step === 1 && (
        <div className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle>Choose a Persona</CardTitle>
              <CardDescription>
                Pick a pre-built trading personality. Each persona has sensible defaults for strategy style and risk parameters.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              {(["degen", "cfo", "quant", "custom"] as Persona[]).map((p) => (
                <PersonaCard
                  key={p}
                  persona={p}
                  selected={persona === p}
                  onClick={() => handlePersonaSelect(p)}
                />
              ))}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Agent Name</CardTitle>
            </CardHeader>
            <CardContent>
              <Input
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Degen SOL Chaser, CFO BTC Hedge..."
                className="text-sm"
              />
            </CardContent>
          </Card>
        </div>
      )}

      {/* STEP 2: Strategy */}
      {step === 2 && (
        <div className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle>Trading Strategy</CardTitle>
              <CardDescription>
                Describe your trading strategy in plain English. The more specific you are, the better your agent will perform. This becomes the agent&apos;s system prompt.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <Textarea
                value={systemPrompt || template.defaultSystemPrompt}
                onChange={(e) => setSystemPrompt(e.target.value)}
                placeholder="Describe your trading strategy..."
                className="min-h-[300px]"
              />
              <div className="rounded-md border border-border bg-secondary/50 p-3">
                <p className="text-xs text-muted-foreground">
                  <span className="text-foreground font-medium">Hard guardrails</span>{" "}
                  are injected automatically. Your agent cannot override position size, leverage, or drawdown limits — these are enforced at the execution middleware level.
                </p>
              </div>
            </CardContent>
          </Card>

          <Card className="border-dashed">
            <CardHeader>
              <CardTitle className="text-[11px] text-muted-foreground uppercase tracking-wider">
                Final System Prompt Preview
              </CardTitle>
            </CardHeader>
            <CardContent>
              <pre className="text-xs font-mono text-muted-foreground whitespace-pre-wrap bg-secondary/50 p-3 rounded-md max-h-40 overflow-auto">
{`[Persona: ${PERSONA_TEMPLATES[persona].name}]

${systemPrompt || template.defaultSystemPrompt}

[HARD GUARDRAILS - non-negotiable]
- Max position: ${riskLimits.maxPositionPct || 5}% of portfolio
- Max leverage: ${riskLimits.maxLeverage || 10}x
- Daily drawdown limit: ${riskLimits.dailyDrawdownPct || 20}%
- Allowed markets: ${markets.join(", ")}
- Max open positions: ${riskLimits.maxOpenPositions || 3}
- Cooldown after loss: ${riskLimits.cooldownAfterLossMin || 15}min
- Forbidden: withdrawals, transfers, account modifications`}
              </pre>
            </CardContent>
          </Card>
        </div>
      )}

      {/* STEP 3: Risk Limits */}
      {step === 3 && (
        <div className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle>Risk Guardrails</CardTitle>
              <CardDescription>
                These limits are enforced at the execution middleware — the agent cannot override them regardless of its strategy description.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-6">
              <Slider
                label="Max Position Size (% of portfolio)"
                value={riskLimits.maxPositionPct || 5}
                onChange={(v) => setRiskLimits({ maxPositionPct: v })}
                min={1}
                max={50}
                step={1}
                formatValue={(v) => `${v}%`}
              />

              <Slider
                label="Max Leverage"
                value={riskLimits.maxLeverage || 10}
                onChange={(v) => setRiskLimits({ maxLeverage: v })}
                min={1}
                max={100}
                step={1}
                formatValue={(v) => `${v}x`}
              />

              <Slider
                label="Daily Drawdown Limit"
                value={riskLimits.dailyDrawdownPct || 20}
                onChange={(v) => setRiskLimits({ dailyDrawdownPct: v })}
                min={1}
                max={75}
                step={1}
                formatValue={(v) => `${v}%`}
              />

              <Slider
                label="Max Open Positions"
                value={riskLimits.maxOpenPositions || 3}
                onChange={(v) => setRiskLimits({ maxOpenPositions: v })}
                min={1}
                max={10}
                step={1}
                formatValue={(v) => `${v}`}
              />

              <Slider
                label="Max Order Size (USD)"
                value={riskLimits.maxOrderSizeUsd || 5000}
                onChange={(v) => setRiskLimits({ maxOrderSizeUsd: v })}
                min={100}
                max={50000}
                step={100}
                formatValue={(v) => `$${v.toLocaleString()}`}
              />

              <Slider
                label="Cooldown After Loss"
                value={riskLimits.cooldownAfterLossMin || 15}
                onChange={(v) => setRiskLimits({ cooldownAfterLossMin: v })}
                min={1}
                max={120}
                step={5}
                formatValue={(v) => `${v} min`}
              />
            </CardContent>
          </Card>
        </div>
      )}

      {/* STEP 4: Markets */}
      {step === 4 && (
        <div className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle>Trading Markets</CardTitle>
              <CardDescription>
                Select which Jupiter Perps markets your agent can trade. The agent is restricted to these markets only.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-2">
              {JUPITER_MARKETS.map((market) => {
                const selected = markets.includes(market.symbol);
                return (
                  <button
                    key={market.symbol}
                    onClick={() => toggleMarket(market.symbol)}
                    className={cn(
                      "w-full flex items-center justify-between p-3 rounded-md border transition-colors",
                      selected
                        ? "border-foreground/30 bg-foreground/5"
                        : "border-border hover:border-foreground/20"
                    )}
                  >
                    <div className="flex items-center gap-3">
                      <div
                        className={cn(
                          "flex h-4 w-4 items-center justify-center rounded border transition-colors",
                          selected
                            ? "border-foreground bg-foreground text-background"
                            : "border-border"
                        )}
                      >
                        {selected && <Check className="h-3 w-3" />}
                      </div>
                      <div className="text-left">
                        <span className="text-sm font-medium text-foreground">{market.symbol}</span>
                        <span className="text-xs text-muted-foreground ml-2 font-mono tabular-nums">
                          Max {market.maxLeverage}x · {market.oracle}
                        </span>
                      </div>
                    </div>
                    <Badge variant="outline" className="text-[10px] font-mono">
                      {market.base}/{market.quote}
                    </Badge>
                  </button>
                );
              })}
            </CardContent>
          </Card>
        </div>
      )}

      {/* STEP 5: Config */}
      {step === 5 && (
        <div className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle>LLM Configuration</CardTitle>
              <CardDescription>
                Bring your own LLM API key. Your key goes directly to the provider — SRPNT never proxies LLM traffic.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <Select
                label="Provider"
                value={llmProvider}
                onChange={(v) => setLlmProvider(v)}
                options={LLM_PROVIDERS}
              />
              <Input
                label="API Key"
                type="password"
                value={llmApiKey}
                onChange={(e) => setLlmApiKey(e.target.value)}
                placeholder="sk-..."
                className="font-mono text-sm"
              />
              <Input
                label="Model"
                value={llmModel}
                onChange={(e) => setLlmModel(e.target.value)}
                placeholder="gpt-4o"
                className="text-sm"
              />
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Hosting</CardTitle>
              <CardDescription>
                Where should the agent runtime be deployed?
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-2">
              {HOSTING_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  onClick={() => setHostingProvider(opt.value)}
                  className={cn(
                    "w-full text-left p-3 rounded-md border transition-colors",
                    hostingProvider === opt.value
                      ? "border-foreground/30 bg-foreground/5"
                      : "border-border hover:border-foreground/20"
                  )}
                >
                  <div className="flex items-center gap-2">
                    <div
                      className={cn(
                        "flex h-4 w-4 items-center justify-center rounded-full border transition-colors",
                        hostingProvider === opt.value
                          ? "border-foreground bg-foreground"
                          : "border-border"
                      )}
                    >
                      {hostingProvider === opt.value && (
                        <Check className="h-2.5 w-2.5 text-background" />
                      )}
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

          {hostingProvider !== "local" && (
            <Card>
              <CardHeader>
                <CardTitle>Hosting API Key</CardTitle>
                <CardDescription>Required for {hostingProvider === "railway" ? "Railway" : "Helius"} deployment.</CardDescription>
              </CardHeader>
              <CardContent>
                <Input
                  label="API Key"
                  type="password"
                  value={hostingApiKey}
                  onChange={(e) => setHostingApiKey(e.target.value)}
                  placeholder={hostingProvider === "railway" ? "railway_..." : "helius_..."}
                  className="font-mono text-sm"
                />
              </CardContent>
            </Card>
          )}

          <Card>
            <CardHeader>
              <CardTitle>Visibility</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2">
              {VISIBILITY_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  onClick={() => setVisibility(opt.value as "private" | "unlisted")}
                  className={cn(
                    "w-full text-left p-3 rounded-md border transition-colors",
                    visibility === opt.value
                      ? "border-foreground/30 bg-foreground/5"
                      : "border-border hover:border-foreground/20"
                  )}
                >
                  <div className="flex items-center gap-2">
                    <div
                      className={cn(
                        "flex h-4 w-4 items-center justify-center rounded-full border transition-colors",
                        visibility === opt.value
                          ? "border-foreground bg-foreground"
                          : "border-border"
                      )}
                    >
                      {visibility === opt.value && (
                        <Check className="h-2.5 w-2.5 text-background" />
                      )}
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
        </div>
      )}

      {/* STEP 6: Review */}
      {step === 6 && (
        <div className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle>Ready to Deploy</CardTitle>
              <CardDescription>
                Review your agent configuration before deployment.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-6">
              {/* Summary */}
              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-1">
                  <p className="text-[11px] text-muted-foreground uppercase tracking-wider">Agent Name</p>
                  <p className="text-sm font-mono tabular-nums text-foreground">
                    {name || "Unnamed Agent"}
                  </p>
                </div>
                <div className="space-y-1">
                  <p className="text-[11px] text-muted-foreground uppercase tracking-wider">Persona</p>
                  <Badge variant={persona}>{PERSONA_TEMPLATES[persona].name}</Badge>
                </div>
                <div className="space-y-1">
                  <p className="text-[11px] text-muted-foreground uppercase tracking-wider">LLM</p>
                  <p className="text-sm font-mono tabular-nums text-foreground">
                    {llmProvider} · {llmModel}
                  </p>
                </div>
                <div className="space-y-1">
                  <p className="text-[11px] text-muted-foreground uppercase tracking-wider">Hosting</p>
                  <p className="text-sm text-foreground capitalize">
                    {hostingProvider}
                  </p>
                </div>
                <div className="space-y-1">
                  <p className="text-[11px] text-muted-foreground uppercase tracking-wider">Visibility</p>
                  <p className="text-sm text-foreground capitalize">
                    {visibility}
                  </p>
                </div>
                <div className="space-y-1">
                  <p className="text-[11px] text-muted-foreground uppercase tracking-wider">Markets</p>
                  <p className="text-sm font-mono tabular-nums text-foreground">
                    {markets.join(", ")}
                  </p>
                </div>
              </div>

              {/* Risk Summary */}
              <div className="rounded-md border border-border bg-secondary/50 p-4 space-y-3">
                <p className="text-[11px] text-muted-foreground uppercase tracking-wider">
                  Risk Limits
                </p>
                <div className="grid grid-cols-3 gap-4">
                  <div>
                    <p className="text-xs text-muted-foreground">Max Position</p>
                    <p className="text-sm font-mono tabular-nums font-medium text-foreground">
                      {riskLimits.maxPositionPct}%
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-muted-foreground">Max Leverage</p>
                    <p className="text-sm font-mono tabular-nums font-medium text-foreground">
                      {riskLimits.maxLeverage}x
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-muted-foreground">Daily DD</p>
                    <p className="text-sm font-mono tabular-nums font-medium text-foreground">
                      {riskLimits.dailyDrawdownPct}%
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-muted-foreground">Max Orders</p>
                    <p className="text-sm font-mono tabular-nums font-medium text-foreground">
                      ${(riskLimits.maxOrderSizeUsd || 5000).toLocaleString()}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-muted-foreground">Cooldown</p>
                    <p className="text-sm font-mono tabular-nums font-medium text-foreground">
                      {riskLimits.cooldownAfterLossMin}min
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-muted-foreground">Open Positions</p>
                    <p className="text-sm font-mono tabular-nums font-medium text-foreground">
                      Max {riskLimits.maxOpenPositions}
                    </p>
                  </div>
                </div>
              </div>

              {/* Non-custodial notice */}
              <div className="rounded-md border border-border p-4">
                <p className="text-sm font-medium text-foreground">Non-Custodial</p>
                <p className="text-xs text-muted-foreground mt-1">
                  Your agent operates with delegated permissions from your wallet. It can trade but cannot withdraw funds. You can revoke access at any time.
                </p>
              </div>

              {/* Paper trading notice */}
              <div className="rounded-md border border-border p-4">
                <p className="text-sm font-medium text-foreground">Starting in Paper Mode</p>
                <p className="text-xs text-muted-foreground mt-1">
                  Your agent will run in paper trading mode with simulated fills. Switch to live trading after 7 days of paper history.
                </p>
              </div>
            </CardContent>
          </Card>
        </div>
      )}

      {/* Navigation */}
      <div className="flex items-center justify-between pt-2">
        {step > 1 ? (
          <Button variant="ghost" onClick={handleBack}>
            <ArrowLeft className="h-4 w-4" />
            Back
          </Button>
        ) : (
          <div />
        )}

        {step < 6 ? (
          <Button onClick={handleNext}>
            Next
            <ArrowRight className="h-4 w-4" />
          </Button>
        ) : (
          <Button onClick={handleDeploy} disabled={createMutation.isPending || !name.trim()}>
            {createMutation.isPending ? (
              <><Loader2 className="h-4 w-4 animate-spin" /> Deploying...</>
            ) : (
              <><Check className="h-4 w-4" /> Deploy Agent</>
            )}
          </Button>
        )}
      </div>
    </div>
  );
}