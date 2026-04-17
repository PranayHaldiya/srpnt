"use client";

import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { useAgents } from "@/lib/hooks";
import { useAuth } from "@/lib/auth";
import { formatUSD, cn } from "@/lib/utils";
import { PERSONA_TEMPLATES } from "@/lib/types";
import Link from "next/link";
import { useMemo } from "react";

export default function DashboardPage() {
  const { isAuthenticated } = useAuth();
  const { data: agents, isLoading } = useAgents();

  const stats = useMemo(() => {
    if (!agents || agents.length === 0) {
      return { totalValue: 0, totalPnl: 0, agentCount: 0, liveAgentCount: 0, avgWinRate: 0, avgSharpe: 0 };
    }
    const liveAgents = agents.filter((a) => a.mode === "live");
    return {
      totalValue: 10000 + agents.reduce((sum, a) => sum + a.totalPnl, 0),
      totalPnl: agents.reduce((sum, a) => sum + a.totalPnl, 0),
      agentCount: agents.length,
      liveAgentCount: liveAgents.length,
      avgWinRate: agents.length > 0 ? agents.reduce((sum, a) => sum + a.winRate, 0) / agents.length : 0,
      avgSharpe: agents.length > 0 ? agents.reduce((sum, a) => sum + (a.sharpeRatio ?? 0), 0) / agents.length : 0,
    };
  }, [agents]);

  if (!isAuthenticated) {
    return (
      <div className="mx-auto max-w-5xl px-6 py-10 space-y-8">
        <div className="flex flex-col items-center justify-center min-h-[50vh] text-center space-y-4">
          <h1 className="text-xl font-semibold text-foreground tracking-tight">SRPNT</h1>
          <p className="text-sm text-muted-foreground max-w-md">
            Non-custodial agentic perps trading on Solana. Connect your wallet to get started.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-5xl px-6 py-10 space-y-10">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-semibold text-foreground tracking-tight">Dashboard</h1>
          <p className="text-sm text-muted-foreground mt-0.5">
            {!agents || agents.length === 0 ? "Get started by creating your first agent" : `${stats.liveAgentCount} of ${stats.agentCount} agents live`}
          </p>
        </div>
        <Link href="/agents/new">
          <Button>New Agent</Button>
        </Link>
      </div>

      {isLoading && (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-px bg-border rounded-lg overflow-hidden">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="bg-card px-4 py-3">
              <div className="h-3 w-16 rounded bg-muted animate-pulse mb-2" />
              <div className="h-5 w-24 rounded bg-muted animate-pulse" />
            </div>
          ))}
        </div>
      )}

      {agents && agents.length > 0 && !isLoading && (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-px bg-border rounded-lg overflow-hidden">
          {[
            { label: "Portfolio Value", value: formatUSD(stats.totalValue) },
            { label: "Total PnL", value: `${stats.totalPnl >= 0 ? "+" : ""}${stats.totalPnl.toFixed(2)}%` },
            { label: "Win Rate", value: `${stats.avgWinRate.toFixed(0)}%` },
            { label: "Agents", value: `${stats.liveAgentCount}/${stats.agentCount}` },
          ].map((s) => (
            <div key={s.label} className="bg-card px-4 py-3">
              <p className="text-[11px] text-muted-foreground uppercase tracking-wider">{s.label}</p>
              <p className={cn("text-lg font-semibold font-mono tabular-nums mt-0.5", s.label === "Total PnL" && (stats.totalPnl >= 0 ? "text-success" : "text-destructive"))}>
                {s.value}
              </p>
            </div>
          ))}
        </div>
      )}

      <div>
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-sm font-medium text-foreground">Agents</h2>
          {agents && agents.length > 0 && (
            <Link href="/agents" className="text-xs text-muted-foreground hover:text-foreground transition-colors">
              View all
            </Link>
          )}
        </div>

        {!agents || agents.length === 0 ? (
          <Card>
            <CardContent className="py-16 flex flex-col items-center text-center">
              <p className="text-sm text-foreground mb-1">No agents yet</p>
              <p className="text-xs text-muted-foreground mb-4 max-w-xs">Create an agent to start trading perpetual futures on Solana.</p>
              <Link href="/agents/new"><Button size="sm">Create Agent</Button></Link>
            </CardContent>
          </Card>
        ) : (
          <Card>
            <div className="divide-y divide-border">
              {agents.slice(0, 5).map((agent) => (
                <Link key={agent.id} href={`/agents/${agent.id}`} className="flex items-center justify-between px-5 py-3.5 transition-colors hover:bg-accent/50">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className={cn("h-2 w-2 rounded-full flex-shrink-0", agent.status === "running" ? "bg-success" : agent.status === "paused" ? "bg-yellow-500" : "bg-muted-foreground/30")} />
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-foreground truncate">{agent.name}</p>
                      <p className="text-xs text-muted-foreground">{PERSONA_TEMPLATES[agent.persona as keyof typeof PERSONA_TEMPLATES]?.name ?? agent.persona} · {agent.totalTrades} trades</p>
                    </div>
                  </div>
                  <div className="flex items-center gap-4">
                    <span className={cn("text-sm font-mono tabular-nums", agent.totalPnl >= 0 ? "text-success" : "text-destructive")}>
                      {agent.totalPnl >= 0 ? "+" : ""}{agent.totalPnl.toFixed(2)}%
                    </span>
                    <span className="text-xs text-muted-foreground hidden sm:block">{agent.winRate.toFixed(0)}% win</span>
                  </div>
                </Link>
              ))}
            </div>
          </Card>
        )}
      </div>
    </div>
  );
}