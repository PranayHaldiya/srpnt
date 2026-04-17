"use client";

import { useParams } from "next/navigation";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ProgressBar } from "@/components/ui/progress";
import { useAgent, useAgentTrades, useAgentPerformance, useAgentRiskStatus, useStartAgent, usePauseAgent, useChangeAgentMode, useWithdraw } from "@/lib/hooks";
import { PerformanceChart } from "@/components/ui/performance-chart";
import { useAuth } from "@/lib/auth";
import { PERSONA_TEMPLATES } from "@/lib/types";
import { cn, formatPnL, truncateAddress } from "@/lib/utils";
import { ArrowLeft, Pause, Play, Loader2, Wallet, ArrowDownToLine } from "lucide-react";
import { useWallet } from "@solana/wallet-adapter-react";
import { PublicKey, Transaction, SystemProgram, LAMPORTS_PER_SOL } from "@solana/web3.js";
import { getAssociatedTokenAddress, createTransferInstruction, TOKEN_PROGRAM_ID, createAssociatedTokenAccountInstruction, ASSOCIATED_TOKEN_PROGRAM_ID } from "@solana/spl-token";
import Link from "next/link";
import { useCallback, useState } from "react";

const USDC_MINT = new PublicKey("EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v");
const RPC_URL = process.env.NEXT_PUBLIC_SOLANA_RPC_URL || process.env.NEXT_PUBLIC_HELIUS_RPC_URL || "https://api.mainnet-beta.solana.com";

export default function AgentDetailPage() {
  const params = useParams();
  const agentId = params.id as string;
  const { isAuthenticated } = useAuth();
  const { publicKey, sendTransaction, connected } = useWallet();
  const [funding, setFunding] = useState(false);
  const [fundAmount, setFundAmount] = useState("100");
  const [withdrawAmount, setWithdrawAmount] = useState("");
  const [withdrawing, setWithdrawing] = useState(false);
  const withdrawMutation = useWithdraw();

  const { data: agent, isLoading: agentLoading } = useAgent(agentId);
  const { data: tradesData } = useAgentTrades(agentId, 10);
  const { data: perfData } = useAgentPerformance(agentId);
  const { data: riskData } = useAgentRiskStatus(agentId);
  const startMutation = useStartAgent(agentId);
  const pauseMutation = usePauseAgent(agentId);
  const modeMutation = useChangeAgentMode(agentId);

  const handleFundAgent = useCallback(async () => {
    if (!publicKey || !sendTransaction || !agent?.agentPubkey) return;
    setFunding(true);
    try {
      const { Connection } = await import("@solana/web3.js");
      const connection = new Connection(RPC_URL, "confirmed");
      const toPubkey = new PublicKey(agent.agentPubkey);
      const amount = parseFloat(fundAmount);
      if (isNaN(amount) || amount <= 0) throw new Error("Invalid amount");

      const fromAta = await getAssociatedTokenAddress(USDC_MINT, publicKey);
      const toAta = await getAssociatedTokenAddress(USDC_MINT, toPubkey);
      const amountLamports = BigInt(Math.round(amount * 1_000_000));

      const instructions = [];

      const toAtaInfo = await connection.getAccountInfo(toAta);
      if (!toAtaInfo) {
        instructions.push(
          createAssociatedTokenAccountInstruction(
            publicKey,
            toAta,
            toPubkey,
            USDC_MINT,
            TOKEN_PROGRAM_ID,
            ASSOCIATED_TOKEN_PROGRAM_ID
          )
        );
      }

      instructions.push(
        createTransferInstruction(
          fromAta,
          toAta,
          publicKey,
          amountLamports,
          [],
          TOKEN_PROGRAM_ID
        )
      );

      const { blockhash } = await connection.getLatestBlockhash("confirmed");
      const transaction = new Transaction();
      transaction.recentBlockhash = blockhash;
      transaction.feePayer = publicKey;
      instructions.forEach((ix) => transaction.add(ix));

      const signature = await sendTransaction(transaction, connection);
      await connection.confirmTransaction(signature, "confirmed");
    } catch (err: any) {
      console.error("Fund agent failed:", err);
    } finally {
      setFunding(false);
    }
  }, [publicKey, sendTransaction, agent?.agentPubkey, fundAmount]);

  const handleWithdraw = useCallback(async () => {
    if (!publicKey || !agent?.agentPubkey) return;
    const amount = parseFloat(withdrawAmount);
    if (isNaN(amount) || amount <= 0) return;
    setWithdrawing(true);
    try {
      await withdrawMutation.mutateAsync({
        agentId: agent.id,
        amountUsd: amount,
        toAddress: publicKey.toBase58(),
      });
      setWithdrawAmount("");
    } catch (err: any) {
      console.error("Withdraw failed:", err);
    } finally {
      setWithdrawing(false);
    }
  }, [publicKey, agent?.agentPubkey, agent?.id, withdrawAmount, withdrawMutation]);

  if (!isAuthenticated) {
    return (
      <div className="mx-auto max-w-5xl px-6 py-10 flex flex-col items-center justify-center min-h-[50vh]">
        <p className="text-sm text-muted-foreground">Connect your wallet to view agent details.</p>
      </div>
    );
  }

  if (agentLoading) {
    return (
      <div className="mx-auto max-w-5xl px-6 py-10 flex items-center justify-center min-h-[50vh]">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  if (!agent) {
    return (
      <div className="mx-auto max-w-5xl px-6 py-10 flex flex-col items-center justify-center min-h-[50vh]">
        <p className="text-sm text-foreground mb-1">Agent not found</p>
        <p className="text-xs text-muted-foreground mb-4">This agent may have been deleted.</p>
        <Link href="/agents"><Button>Back to Agents</Button></Link>
      </div>
    );
  }

  const persona = (agent.persona ?? "degen") as keyof typeof PERSONA_TEMPLATES;
  const template = PERSONA_TEMPLATES[persona];
  const riskLimits = (agent.riskLimits ?? {}) as Record<string, number | string[]>;
  const riskStatus = riskData?.riskStatus as Record<string, number> | undefined;
  const trades = tradesData?.trades ?? [];

  const handleToggleStatus = () => {
    if (agent.status === "running") {
      pauseMutation.mutate(undefined);
    } else {
      startMutation.mutate(undefined);
    }
  };

  const handleToggleMode = () => {
    modeMutation.mutate(agent.mode === "paper" ? "LIVE" : "PAPER");
  };

  return (
    <div className="mx-auto max-w-5xl px-6 py-10 space-y-8">
      <div className="flex items-start justify-between gap-4">
        <div className="flex items-center gap-3">
          <Link href="/agents" className="text-muted-foreground hover:text-foreground transition-colors">
            <ArrowLeft className="h-4 w-4" />
          </Link>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-xl font-semibold text-foreground tracking-tight">{agent.name}</h1>
              <Badge variant={persona as "degen" | "cfo" | "quant" | "custom"}>{template?.name ?? agent.persona}</Badge>
              <Badge variant={agent.mode as "live" | "paper"}>{agent.mode.toUpperCase()}</Badge>
              <div className={cn("h-2 w-2 rounded-full", agent.status === "running" ? "bg-success" : agent.status === "paused" ? "bg-yellow-500" : "bg-muted-foreground/30")} />
            </div>
            <p className="text-xs text-muted-foreground mt-0.5">{agent.totalTrades} trades · {riskLimits.maxLeverage as number}x</p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={handleToggleStatus} disabled={startMutation.isPending || pauseMutation.isPending}>
            {agent.status === "running" ? <><Pause className="h-3 w-3" /> Pause</> : <><Play className="h-3 w-3" /> Resume</>}
          </Button>
          <Button variant="outline" size="sm" onClick={handleToggleMode} disabled={modeMutation.isPending}>
            {agent.mode === "paper" ? "Go Live" : "Go Paper"}
          </Button>
        </div>
      </div>

      {agent.agentPubkey && (
        <Card>
          <CardHeader><CardTitle>Agent Wallet</CardTitle></CardHeader>
          <CardContent>
            <div className="space-y-3">
              <div className="flex items-center justify-between text-xs">
                <span className="text-muted-foreground">Address</span>
                <span className="font-mono text-foreground">{truncateAddress(agent.agentPubkey)}</span>
              </div>
              <div className="flex items-center gap-2">
                <input
                  type="number"
                  value={fundAmount}
                  onChange={(e) => setFundAmount(e.target.value)}
                  placeholder="USDC amount"
                  className="h-8 w-28 rounded-md border border-input bg-background px-2 text-xs font-mono tabular-nums text-foreground focus:outline-none focus:ring-1 focus:ring-ring"
                  min="1"
                  step="10"
                />
                <Button
                  size="sm"
                  onClick={handleFundAgent}
                  disabled={funding || !connected || !publicKey}
                >
                  {funding ? <Loader2 className="h-3 w-3 animate-spin" /> : <Wallet className="h-3 w-3" />}
                  Fund Agent
                </Button>
              </div>
              {!connected && (
                <p className="text-[10px] text-muted-foreground">Connect your wallet to fund this agent.</p>
              )}
              <div className="border-t border-border pt-3 mt-3">
                <p className="text-[11px] text-muted-foreground uppercase tracking-wider mb-2">Withdraw to your wallet</p>
                <div className="flex items-center gap-2">
                  <input
                    type="number"
                    value={withdrawAmount}
                    onChange={(e) => setWithdrawAmount(e.target.value)}
                    placeholder="USDC amount"
                    className="h-8 w-28 rounded-md border border-input bg-background px-2 text-xs font-mono tabular-nums text-foreground focus:outline-none focus:ring-1 focus:ring-ring"
                    min="1"
                    step="10"
                  />
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={handleWithdraw}
                    disabled={withdrawing || !connected || !publicKey || agent.status === "running"}
                  >
                    {withdrawing ? <Loader2 className="h-3 w-3 animate-spin" /> : <ArrowDownToLine className="h-3 w-3" />}
                    Withdraw
                  </Button>
                </div>
                {agent.status === "running" && (
                  <p className="text-[10px] text-yellow-500 mt-1">Stop agent before withdrawing.</p>
                )}
              </div>
            </div>
          </CardContent>
        </Card>
      )}

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-px bg-border rounded-lg overflow-hidden">
        <div className="bg-card px-4 py-3">
          <p className="text-[11px] text-muted-foreground uppercase tracking-wider">PnL</p>
          <p className={cn("text-lg font-semibold font-mono tabular-nums mt-0.5", agent.totalPnl >= 0 ? "text-success" : "text-destructive")}>{formatPnL(agent.totalPnl)}</p>
        </div>
        <div className="bg-card px-4 py-3">
          <p className="text-[11px] text-muted-foreground uppercase tracking-wider">Win Rate</p>
          <p className="text-lg font-semibold font-mono tabular-nums text-foreground mt-0.5">{agent.winRate.toFixed(0)}%</p>
        </div>
        <div className="bg-card px-4 py-3">
          <p className="text-[11px] text-muted-foreground uppercase tracking-wider">Sharpe</p>
          <p className={cn("text-lg font-semibold font-mono tabular-nums mt-0.5", (agent.sharpeRatio ?? 0) >= 1 ? "text-success" : "text-yellow-500")}>{(agent.sharpeRatio ?? 0).toFixed(2)}</p>
        </div>
        <div className="bg-card px-4 py-3">
          <p className="text-[11px] text-muted-foreground uppercase tracking-wider">Max DD</p>
          <p className="text-lg font-semibold font-mono tabular-nums text-destructive mt-0.5">{agent.maxDrawdown.toFixed(1)}%</p>
        </div>
      </div>

      <Card>
        <CardHeader><CardTitle>Performance</CardTitle></CardHeader>
        <CardContent>
          <PerformanceChart
            data={(perfData?.history ?? []).map((h: any) => ({
              date: h.date,
              value: h.value,
              pnl: h.unrealizedPnl ?? 0,
            }))}
          />
        </CardContent>
      </Card>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 space-y-4">
          {riskStatus && (
            <Card>
              <CardHeader><CardTitle>Risk Utilization</CardTitle></CardHeader>
              <CardContent className="space-y-3">
                <ProgressBar label="Drawdown" value={riskStatus.dailyDrawdownUsed} max={riskStatus.dailyDrawdownLimit} color={riskStatus.dailyDrawdownUsed > riskStatus.dailyDrawdownLimit * 0.8 ? "destructive" : "primary"} />
                <ProgressBar label="Leverage" value={riskStatus.leverageUsed} max={riskStatus.leverageLimit} color="warning" />
                <ProgressBar label="Positions" value={riskStatus.positionsUsed} max={riskStatus.positionsLimit} color="success" />
              </CardContent>
            </Card>
          )}

          <Card>
            <CardHeader><CardTitle>Recent Trades</CardTitle></CardHeader>
            <CardContent>
              {trades.length === 0 ? (
                <p className="text-xs text-muted-foreground py-4">No trades yet.</p>
              ) : (
                <div className="space-y-0">
                  {trades.map((trade) => (
                    <div key={trade.id} className="flex items-center justify-between py-2 border-b border-border last:border-0">
                      <div className="flex items-center gap-2">
                        <span className={cn("text-[10px] font-mono font-bold px-1.5 py-0.5 rounded", trade.side === "long" ? "text-success bg-success/10" : "text-destructive bg-destructive/10")}>{trade.side === "long" ? "L" : "S"}</span>
                        <span className="text-sm text-foreground">{trade.market}</span>
                      </div>
                      <span className={cn("text-sm font-mono tabular-nums", (trade.realizedPnl ?? 0) >= 0 ? "text-success" : "text-destructive")}>{formatPnL(trade.realizedPnl ?? 0)}</span>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </div>

        <div className="space-y-4">
          <Card>
            <CardHeader><CardTitle>Config</CardTitle></CardHeader>
            <CardContent className="space-y-2">
              {[
                { label: "LLM", value: `${agent.llmProvider} · ${agent.llmModel}` },
                { label: "Markets", value: Array.isArray(riskLimits.allowedMarkets) ? (riskLimits.allowedMarkets as string[]).slice(0, 2).join(", ") : "\u2014" },
                { label: "Visibility", value: agent.visibility },
              ].map(({ label, value }) => (
                <div key={label} className="flex items-center justify-between text-xs">
                  <span className="text-muted-foreground">{label}</span>
                  <span className="font-mono text-foreground">{value}</span>
                </div>
              ))}
            </CardContent>
          </Card>

          {template && (
            <Card>
              <CardHeader><CardTitle>Strategy</CardTitle></CardHeader>
              <CardContent>
                <pre className="text-xs text-muted-foreground whitespace-pre-wrap bg-secondary/50 p-3 rounded-md max-h-40 overflow-auto font-mono">
                  {(agent.systemPrompt || template.defaultSystemPrompt).slice(0, 280)}...
                </pre>
              </CardContent>
            </Card>
          )}
        </div>
      </div>
    </div>
  );
}
