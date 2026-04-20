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

export const DEFAULT_RISK_LIMITS: RiskLimits = {
  maxPositionPct: 10,
  maxLeverage: 20,
  dailyDrawdownPct: 15,
  weeklyDrawdownPct: 25,
  maxOpenPositions: 5,
  maxOrderSizeUsd: 10_000,
  cooldownAfterLossMin: 15,
  allowedMarkets: ["SOL-PERP", "BTC-PERP", "ETH-PERP"],
};
