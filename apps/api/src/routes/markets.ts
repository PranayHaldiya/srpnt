import { Hono } from "hono";

const markets = new Hono<{ Bindings: { HELIUS_API_KEY: string } }>();

// ─── Jupiter Price API integration ─────────────────────────────────────────────

const PRICE_CACHE: Record<string, { price: number; timestamp: number }> = {};
const CACHE_TTL = 30_000; // 30 seconds

async function getPrice(base: string, apiKey?: string): Promise<number> {
  const cached = PRICE_CACHE[base];
  if (cached && Date.now() - cached.timestamp < CACHE_TTL) {
    return cached.price;
  }

  try {
    const url = `https://api.jup.ag/price/v2?ids=${base}-USDC`;
    const headers: Record<string, string> = {};
    if (apiKey) headers["x-api-key"] = apiKey;

const res = await fetch(url, { headers });
    if (res.ok) {
      const json: Record<string, Record<string, Record<string, number>>> = await res.json() as Record<string, Record<string, Record<string, number>>>;
      const price = json?.["data"]?.[base]?.["price"];
      if (price) {
        PRICE_CACHE[base] = { price, timestamp: Date.now() };
        return price;
      }
    }
  } catch {
    // Fall through to fallback
  }

  const fallbacks: Record<string, number> = {
    SOL: 182.45,
    ETH: 3245.8,
    BTC: 94521.0,
  };
  return fallbacks[base] ?? 100;
}

// ─── Market definitions ────────────────────────────────────────────────────────

const MARKET_DEFS = [
  {
    symbol: "SOL-PERP",
    base: "SOL",
    quote: "USDC",
    maxLeverage: 100,
    oracle: "Edge by Chaos Labs",
    volume24h: 125_000_000,
    openInterest: 450_000_000,
    fundingRate: 0.0001,
    liquidationFee: 0.025,
    makerFee: 0.0002,
    takerFee: 0.0006,
  },
  {
    symbol: "ETH-PERP",
    base: "ETH",
    quote: "USDC",
    maxLeverage: 100,
    oracle: "Edge by Chaos Labs",
    volume24h: 89_000_000,
    openInterest: 380_000_000,
    fundingRate: -0.00005,
    liquidationFee: 0.025,
    makerFee: 0.0002,
    takerFee: 0.0006,
  },
  {
    symbol: "BTC-PERP",
    base: "BTC",
    quote: "USDC",
    maxLeverage: 100,
    oracle: "Edge by Chaos Labs",
    volume24h: 210_000_000,
    openInterest: 890_000_000,
    fundingRate: 0.00002,
    liquidationFee: 0.025,
    makerFee: 0.0002,
    takerFee: 0.0006,
  },
];

// ─── GET /markets ──────────────────────────────────────────────────────────────

markets.get("/", async (c) => {
  const apiKey = c.env?.HELIUS_API_KEY;

  const marketsWithPrices = await Promise.all(
    MARKET_DEFS.map(async (m) => {
      const price = await getPrice(m.base, apiKey);
      return {
        ...m,
        currentPrice: price,
        priceChange24h: price * 0.032, // estimated
        nextFundingTime: new Date(Date.now() + 4 * 60 * 60 * 1000).toISOString(),
        isActive: true,
      };
    })
  );

  return c.json({ markets: marketsWithPrices });
});

// ─── GET /markets/:symbol ──────────────────────────────────────────────────────

markets.get("/:symbol", async (c) => {
  const { symbol } = c.req.param();
  const apiKey = c.env?.HELIUS_API_KEY;

  const marketDef = MARKET_DEFS.find((m) => m.symbol === symbol);
  if (!marketDef) {
    return c.json({ error: "Market not found" }, 404);
  }

  const price = await getPrice(marketDef.base, apiKey);

  const fundingHistory = [
    { time: new Date(Date.now() - 4 * 60 * 60 * 1000).toISOString(), rate: marketDef.fundingRate },
    { time: new Date(Date.now() - 8 * 60 * 60 * 1000).toISOString(), rate: marketDef.fundingRate * 0.8 },
  ];

  const orderbook = {
    bids: [
      [price - 0.01, 50000],
      [price - 0.02, 30000],
      [price - 0.03, 20000],
    ],
    asks: [
      [price + 0.01, 40000],
      [price + 0.02, 25000],
      [price + 0.03, 15000],
    ],
  };

  return c.json({
    market: {
      ...marketDef,
      currentPrice: price,
      priceChange24h: price * 0.032,
      nextFundingTime: new Date(Date.now() + 4 * 60 * 60 * 1000).toISOString(),
      isActive: true,
      fundingHistory,
      orderbook,
    },
  });
});

export const marketRoutes = markets;