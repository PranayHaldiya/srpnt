export const SUPPORTED_MARKETS = ["SOL-PERP", "BTC-PERP", "ETH-PERP"] as const;

export type SupportedMarket = (typeof SUPPORTED_MARKETS)[number];

export const MARKET_METADATA: Record<
  SupportedMarket,
  { base: string; quote: string; maxLeverage: number; oracle: string }
> = {
  "SOL-PERP": {
    base: "SOL",
    quote: "USDC",
    maxLeverage: 100,
    oracle: "Edge by Chaos Labs",
  },
  "BTC-PERP": {
    base: "BTC",
    quote: "USDC",
    maxLeverage: 100,
    oracle: "Edge by Chaos Labs",
  },
  "ETH-PERP": {
    base: "ETH",
    quote: "USDC",
    maxLeverage: 100,
    oracle: "Edge by Chaos Labs",
  },
};
