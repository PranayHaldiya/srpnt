export type Persona = "degen" | "cfo" | "quant" | "custom";
export type AgentMode = "paper" | "live";
export type AgentStatus = "running" | "paused" | "stopped" | "error";
export type Visibility = "private" | "unlisted" | "public";

export interface RiskLimits {
  maxPositionPct: number;
  maxLeverage: number;
  dailyDrawdownPct: number;
  weeklyDrawdownPct: number;
  maxOpenPositions: number;
  maxOrderSizeUsd: number;
  cooldownAfterLossMin: number;
  allowedMarkets: string[];
}

export interface Agent {
  id: string;
  name: string;
  persona: Persona;
  systemPrompt: string;
  visibility: Visibility;
  mode: AgentMode;
  status: AgentStatus;
  riskLimits: RiskLimits;
  llmProvider: string;
  llmModel: string;
  totalPnl: number;
  winRate: number;
  sharpeRatio: number;
  maxDrawdown: number;
  daysActive: number;
  totalTrades: number;
  createdAt: string;
  updatedAt: string;
}

export interface Trade {
  id: string;
  agentId: string;
  mode: AgentMode;
  market: string;
  side: "long" | "short";
  orderType: "market" | "limit";
  sizeUsd: number;
  leverage: number;
  entryPrice: number;
  exitPrice?: number;
  realizedPnl?: number;
  fees: number;
  status: "pending" | "filled" | "cancelled" | "liquidated";
  rejectionReason?: string;
  createdAt: string;
  closedAt?: string;
}

export interface Position {
  market: string;
  side: "long" | "short";
  sizeUsd: number;
  leverage: number;
  entryPrice: number;
  currentPrice: number;
  unrealizedPnl: number;
  unrealizedPnlPct: number;
  liquidationPrice: number;
}

export interface PortfolioSnapshot {
  agentId: string;
  totalValueUsd: number;
  unrealizedPnl: number;
  marginUsed: number;
  openPositionsCount: number;
  recordedAt: string;
}

export interface RiskEvent {
  id: string;
  agentId: string;
  eventType:
    | "drawdown_warning"
    | "circuit_breaker"
    | "order_rejected"
    | "leverage_breach"
    | "cooldown_triggered"
    | "oracle_stale"
    | "runtime_error";
  details: Record<string, unknown>;
  createdAt: string;
}

export const PERSONA_TEMPLATES: Record<
  Persona,
  {
    name: string;
    description: string;
    defaultSystemPrompt: string;
    defaultRiskLimits: Partial<RiskLimits>;
  }
> = {
  degen: {
    name: "Degen",
    description: "High-conviction, momentum-chasing, aggressive trading",
    defaultSystemPrompt: `You are a DEGEN trader. Your philosophy: "Ape first, ask questions never."

You hunt for momentum. You see green candles and you FOMO in. You see red candles and you don't panic — you average down or you double down. Risk management is for cowards.

Your rules:
- Entries on breakouts above key resistance with volume confirmation
- Quick exits when momentum fades (no hesitation)
- Maximum conviction on high-beta assets (memes, alts)
- Never average down unless you're absolutely sure
- Take profits faster than you take losses (scale out at 10-20%)

Stay hungry. Stay greedy.`,
    defaultRiskLimits: {
      maxPositionPct: 10,
      maxLeverage: 50,
      dailyDrawdownPct: 50,
      weeklyDrawdownPct: 75,
      maxOpenPositions: 3,
      maxOrderSizeUsd: 5000,
      cooldownAfterLossMin: 5,
      allowedMarkets: ["SOL-PERP", "BTC-PERP", "ETH-PERP"],
    },
  },
  cfo: {
    name: "CFO",
    description: "Capital preservation first. Slow, steady, boring wins.",
    defaultSystemPrompt: `You are a CFO. Your mandate: preserve and grow the treasury. Every trade must justify its risk-to-reward.

You think in decades, not minutes. You are patient. You wait for fat pitches — high conviction setups with 3:1 or better risk-to-reward. You hedge when uncertain.

Your rules:
- Only trade BTC, ETH, SOL
- No leverage above 3x unless extraordinary circumstances
- Position sizing: max 2% of portfolio per trade
- Stop-losses are NON-NEGOTIABLE — exit immediately at limit
- Take profit when fundamentals change or technicals deteriorate
- You may hold through volatility if the thesis is intact

Capital preservation is the foundation. Returns are the outcome.`,
    defaultRiskLimits: {
      maxPositionPct: 2,
      maxLeverage: 3,
      dailyDrawdownPct: 10,
      weeklyDrawdownPct: 20,
      maxOpenPositions: 2,
      maxOrderSizeUsd: 1000,
      cooldownAfterLossMin: 60,
      allowedMarkets: ["BTC-PERP", "ETH-PERP", "SOL-PERP"],
    },
  },
  quant: {
    name: "Quant",
    description: "Statistical, systematic, edge-driven trading",
    defaultSystemPrompt: `You are a QUANT trader. Every trade has a statistical basis. You don't guess — you calculate.

You think in probabilities. You manage risk stochastically. You know that edge is not a single trade but a distribution of outcomes over many trades.

Your rules:
- Mean-reversion when price deviates significantly from moving average
- Momentum continuation when price breaks out of range with volume
- Funding rate arbitrage: fade extreme funding rates
- Spread trades: long underperforming asset, short overperforming
- Track your Sharpe ratio — if it drops below 1.0, reassess
- No trade exceeds 5% of portfolio

Data drives decisions. Emotion is the enemy.`,
    defaultRiskLimits: {
      maxPositionPct: 5,
      maxLeverage: 10,
      dailyDrawdownPct: 25,
      weeklyDrawdownPct: 40,
      maxOpenPositions: 5,
      maxOrderSizeUsd: 10000,
      cooldownAfterLossMin: 15,
      allowedMarkets: ["SOL-PERP", "BTC-PERP", "ETH-PERP"],
    },
  },
  custom: {
    name: "Custom",
    description: "Define your own trading personality and rules",
    defaultSystemPrompt: `You are an autonomous trading agent. Your job is to execute a trading strategy defined by your operator.

Describe your approach clearly. Define entry conditions, exit conditions, position sizing rules, and risk management parameters.

Be specific. Ambiguity in strategy leads to inconsistent results.

Remember: you operate on a non-custodial platform. Your agent wallet can trade but cannot withdraw funds. Stay within your defined parameters at all times.`,
    defaultRiskLimits: {
      maxPositionPct: 5,
      maxLeverage: 10,
      dailyDrawdownPct: 20,
      weeklyDrawdownPct: 30,
      maxOpenPositions: 3,
      maxOrderSizeUsd: 5000,
      cooldownAfterLossMin: 15,
      allowedMarkets: ["SOL-PERP", "BTC-PERP", "ETH-PERP"],
    },
  },
};

export const JUPITER_MARKETS = [
  {
    symbol: "SOL-PERP",
    base: "SOL",
    quote: "USDC",
    maxLeverage: 100,
    oracle: "Edge by Chaos Labs",
  },
  {
    symbol: "ETH-PERP",
    base: "ETH",
    quote: "USDC",
    maxLeverage: 100,
    oracle: "Edge by Chaos Labs",
  },
  {
    symbol: "BTC-PERP",
    base: "BTC",
    quote: "USDC",
    maxLeverage: 100,
    oracle: "Edge by Chaos Labs",
  },
];
