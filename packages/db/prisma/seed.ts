import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

async function main() {
  console.log("Seeding database...");

  const user = await prisma.user.upsert({
    where: { solanaPubkey: "7ExfGzFQq3f9kBxQeWx3YG3v8T5gBmC4nK9L7M2QwXy" },
    update: {},
    create: {
      solanaPubkey: "7ExfGzFQq3f9kBxQeWx3YG3v8T5gBmC4nK9L7M2QwXy",
      displayName: "Demo User",
    },
  });

  console.log(`Created user: ${user.id}`);

  const degenAgent = await prisma.agent.create({
    data: {
      userId: user.id,
      name: "Degen SOL Chaser",
      persona: "DEGEN",
      systemPrompt:
        "You are a DEGEN trader. Aggressive, high-leverage, momentum-riding. You chase volatile SOL movements with tight stops and big conviction. You embrace risk and move fast.",
      visibility: "PUBLIC",
      mode: "LIVE",
      status: "RUNNING",
      encryptedKeypair: "demo_encrypted_degen",
      agentPubkey: "DeGeN1xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx1",
      llmProvider: "openai",
      llmApiKeyEnc: "encrypted_openai_key_demo",
      llmModel: "gpt-4o",
      hostingProvider: "LOCAL",
      maxPositionPct: 10,
      maxLeverage: 50,
      dailyDrawdownPct: 50,
      weeklyDrawdownPct: 70,
      maxOpenPositions: 3,
      maxOrderSizeUsd: 5000,
      cooldownAfterLossMin: 5,
      allowedMarkets: "SOL-PERP",
      totalPnl: 127.5,
      winRate: 64.2,
      sharpeRatio: 1.84,
      maxDrawdown: -8.3,
      paperBalance: 10000,
      paperStartDate: new Date(Date.now() - 14 * 24 * 60 * 60 * 1000),
    },
  });

  const cfoAgent = await prisma.agent.create({
    data: {
      userId: user.id,
      name: "CFO Risk Manager",
      persona: "CFO",
      systemPrompt:
        "You are a CFO trader. Conservative, risk-aware, focused on capital preservation. You use low leverage, strict stop losses, and only enter high-conviction setups with clear risk/reward ratios.",
      visibility: "PRIVATE",
      mode: "PAPER",
      status: "STOPPED",
      encryptedKeypair: "demo_encrypted_cfo",
      agentPubkey: "CfO2xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx2",
      llmProvider: "anthropic",
      llmApiKeyEnc: "encrypted_anthropic_key_demo",
      llmModel: "claude-sonnet-4-20250514",
      hostingProvider: "LOCAL",
      maxPositionPct: 5,
      maxLeverage: 3,
      dailyDrawdownPct: 10,
      weeklyDrawdownPct: 15,
      maxOpenPositions: 2,
      maxOrderSizeUsd: 2000,
      cooldownAfterLossMin: 30,
      allowedMarkets: "SOL-PERP,BTC-PERP,ETH-PERP",
      totalPnl: 0,
      winRate: 0,
      maxDrawdown: 0,
      paperBalance: 10000,
    },
  });

  const quantAgent = await prisma.agent.create({
    data: {
      userId: user.id,
      name: "Quant Statistical Edge",
      persona: "QUANT",
      systemPrompt:
        "You are a QUANT trader. Data-driven, systematic, mean-reversion focused. You identify statistical edges through backtesting and execute mechanically. No emotion, only math.",
      visibility: "UNLISTED",
      mode: "PAPER",
      status: "PAUSED",
      encryptedKeypair: "demo_encrypted_quant",
      agentPubkey: "QuAn3xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx3",
      llmProvider: "openai",
      llmApiKeyEnc: "encrypted_openai_key_demo",
      llmModel: "gpt-4o",
      hostingProvider: "LOCAL",
      maxPositionPct: 8,
      maxLeverage: 10,
      dailyDrawdownPct: 15,
      weeklyDrawdownPct: 25,
      maxOpenPositions: 5,
      maxOrderSizeUsd: 10000,
      cooldownAfterLossMin: 15,
      allowedMarkets: "SOL-PERP,BTC-PERP,ETH-PERP",
      totalPnl: 0,
      winRate: 0,
      maxDrawdown: 0,
      paperBalance: 10000,
    },
  });

  console.log(`Created agents: ${degenAgent.id}, ${cfoAgent.id}, ${quantAgent.id}`);

  const markets = ["SOL-PERP", "ETH-PERP", "BTC-PERP"];
  const sides = ["LONG", "SHORT"];

  const trades = [];
  const now = Date.now();

  for (let i = 0; i < 15; i++) {
    const side = sides[i % 2]!;
    const market = markets[i % 3]!;
    const entryPrice = market === "SOL-PERP" ? 175 + Math.random() * 15 : market === "ETH-PERP" ? 3100 + Math.random() * 200 : 90000 + Math.random() * 5000;
    const pnl = side === "LONG" ? (Math.random() * 80 - 20) : (Math.random() * 60 - 25);
    const sizeUsd = 200 + Math.random() * 800;
    const isClosed = i < 10;
    const exitPrice = entryPrice * (1 + pnl / sizeUsd);

    trades.push(
      prisma.trade.create({
        data: {
          agentId: degenAgent.id,
          mode: "LIVE",
          market,
          side,
          orderType: "MARKET",
          sizeUsd: Math.round(sizeUsd * 100) / 100,
          leverage: Math.floor(5 + Math.random() * 45),
          entryPrice: Math.round(entryPrice * 100) / 100,
          exitPrice: isClosed ? Math.round(exitPrice * 100) / 100 : null,
          realizedPnl: isClosed ? Math.round(pnl * 100) / 100 : null,
          fees: Math.round(sizeUsd * 0.0006 * 100) / 100,
          jupiterTxSignature: isClosed ? `demo_tx_${i}_${Date.now()}` : null,
          status: isClosed ? "FILLED" : "PENDING",
          closedAt: isClosed ? new Date(now - (15 - i) * 4 * 60 * 60 * 1000) : null,
          createdAt: new Date(now - (15 - i) * 6 * 60 * 60 * 1000),
        },
      })
    );
  }

  await prisma.$transaction(trades);

  let balance = 10000;
  const snapshots = [];
  for (let d = 14; d >= 0; d--) {
    const dailyPnl = (Math.random() - 0.4) * 200;
    balance += dailyPnl;
    snapshots.push(
      prisma.portfolioSnapshot.create({
        data: {
          agentId: degenAgent.id,
          mode: "LIVE",
          totalValueUsd: Math.round(balance * 100) / 100,
          unrealizedPnl: Math.round(dailyPnl * 100) / 100,
          marginUsed: Math.round(balance * 0.3 * 100) / 100,
          openPositionsCount: Math.floor(Math.random() * 3) + 1,
          recordedAt: new Date(now - d * 24 * 60 * 60 * 1000),
        },
      })
    );
  }
  await prisma.$transaction(snapshots);

  await prisma.riskEvent.create({
    data: {
      agentId: degenAgent.id,
      eventType: "DRAWDOWN_WARNING",
      details: JSON.stringify({ drawdownPct: 8.3, limit: 50, message: "Daily drawdown at 8.3% of limit" }),
    },
  });

  await prisma.apiKey.create({
    data: {
      userId: user.id,
      provider: "openai",
      keyEnc: "encrypted_demo_openai_key",
      keyPrefix: "...sk-m",
    },
  });

  console.log("Seed complete!");
  console.log(`  User: ${user.solanaPubkey}`);
  console.log(`  Agents: ${degenAgent.id}, ${cfoAgent.id}, ${quantAgent.id}`);
  console.log(`  Trades: 15`);
  console.log(`  Snapshots: 15`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
