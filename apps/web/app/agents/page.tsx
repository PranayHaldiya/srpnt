"use client";

import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useAgents } from "@/lib/hooks";
import { cn, formatPnL } from "@/lib/utils";
import { PERSONA_TEMPLATES } from "@/lib/types";
import type { AgentResponse } from "@/lib/api";
import { Plus, ArrowRight } from "lucide-react";
import Link from "next/link";
import { useState } from "react";

function AgentRow({ agent }: { agent: AgentResponse }) {
  const template = PERSONA_TEMPLATES[agent.persona as keyof typeof PERSONA_TEMPLATES];

  return (
    <div className="group flex items-center justify-between px-5 py-3 transition-colors hover:bg-accent/50">
      <div className="flex items-center gap-3 min-w-0">
        <div className={cn("h-2 w-2 rounded-full flex-shrink-0", agent.status === "running" ? "bg-success" : agent.status === "paused" ? "bg-yellow-500" : "bg-muted-foreground/30")} />
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <p className="text-sm font-medium text-foreground truncate">{agent.name}</p>
            {template && <Badge variant={agent.persona as "degen" | "cfo" | "quant" | "custom"}>{template.name}</Badge>}
            <Badge variant={agent.mode as "live" | "paper"}>{agent.mode.toUpperCase()}</Badge>
          </div>
          <p className="text-xs text-muted-foreground">{String(agent.riskLimits?.maxLeverage ?? "—")}x · {agent.totalTrades} trades</p>
        </div>
      </div>
      <div className="flex items-center gap-4">
        <div className="hidden md:flex items-center gap-6">
          <div className="text-right">
            <p className="text-xs text-muted-foreground">Win Rate</p>
            <p className="text-sm font-mono tabular-nums text-foreground">{agent.winRate.toFixed(0)}%</p>
          </div>
          <div className="text-right">
            <p className="text-xs text-muted-foreground">Sharpe</p>
            <p className={cn("text-sm font-mono tabular-nums", (agent.sharpeRatio ?? 0) >= 1 ? "text-success" : "text-yellow-500")}>{(agent.sharpeRatio ?? 0).toFixed(2)}</p>
          </div>
        </div>
        <span className={cn("text-sm font-mono tabular-nums font-medium", agent.totalPnl >= 0 ? "text-success" : "text-destructive")}>
          {formatPnL(agent.totalPnl)}
        </span>
        <Link href={`/agents/${agent.id}`} className="text-muted-foreground hover:text-foreground transition-colors">
          <ArrowRight className="h-4 w-4" />
        </Link>
      </div>
    </div>
  );
}

export default function AgentsPage() {
  const { data: agents, isLoading } = useAgents();
  const [filter, setFilter] = useState<"all" | "live" | "paper">("all");

  const filtered = (agents ?? []).filter((a) => filter === "all" ? true : a.mode === filter);

  return (
    <div className="mx-auto max-w-5xl px-6 py-10 space-y-8">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-semibold text-foreground tracking-tight">Agents</h1>
          <p className="text-sm text-muted-foreground mt-0.5">{agents?.length ?? 0} deployed</p>
        </div>
        <Link href="/agents/new"><Button><Plus className="h-4 w-4" />New Agent</Button></Link>
      </div>

      <div className="flex items-center gap-1">
        {(["all", "live", "paper"] as const).map((f) => (
          <button
            key={f}
            onClick={() => setFilter(f)}
            className={cn(
              "px-3 py-1.5 rounded-md text-xs font-medium transition-colors",
              filter === f ? "bg-foreground text-background" : "text-muted-foreground hover:text-foreground hover:bg-accent"
            )}
          >
            {f === "all" ? "All" : f === "live" ? "Live" : "Paper"} ({f === "all" ? (agents?.length ?? 0) : (agents?.filter((a) => a.mode === f).length ?? 0)})
          </button>
        ))}
      </div>

      {isLoading ? (
        <Card>
          <div className="divide-y divide-border">
            {Array.from({ length: 3 }).map((_, i) => (
              <div key={i} className="px-5 py-3.5 flex items-center gap-3">
                <div className="h-2 w-2 rounded-full bg-muted animate-pulse" />
                <div className="h-4 w-32 rounded bg-muted animate-pulse" />
              </div>
            ))}
          </div>
        </Card>
      ) : filtered.length === 0 ? (
        <Card>
          <CardContent className="py-16 flex flex-col items-center text-center">
            <p className="text-sm text-foreground mb-1">No agents</p>
            <p className="text-xs text-muted-foreground mb-4">Create your first agent to start trading.</p>
            <Link href="/agents/new"><Button size="sm"><Plus className="h-4 w-4" />Create Agent</Button></Link>
          </CardContent>
        </Card>
      ) : (
        <Card>
          <div className="divide-y divide-border">
            {filtered.map((agent) => <AgentRow key={agent.id} agent={agent} />)}
          </div>
        </Card>
      )}
    </div>
  );
}