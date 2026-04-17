# SRPNT — Agentic Perps Trading Platform

**Describe your strategy. Deploy your agent. Keep your keys.**

SRPNT is a non-custodial, AI-powered perpetual futures trading platform on Solana. Deploy Hermes Agent-powered trading agents that execute strategies 24/7 — with hard risk guardrails enforced at the execution middleware level.

## Tech Stack

| Layer | Technology |
|-------|-----------|
| Frontend | Next.js 15 + Tailwind CSS + shadcn/ui |
| API | Hono (Edge-runtime) |
| Agent Framework | Hermes Agent (Python, v0.9+) |
| Perps DEX | Jupiter Perps |
| Wallet | Privy (TEE-shielded server wallets) |
| Database | PostgreSQL (Neon) + Redis (Upstash) |
| RPC | Helius |

## Quick Start

### Prerequisites

- Node.js 20+
- pnpm 9+
- Docker + Docker Compose
- Python 3.11+ (for agent development)

### Setup

```bash
# Install dependencies
pnpm install

# Copy environment variables
cp .env.example .env

# Start infrastructure (Postgres + Redis)
docker compose -f docker-compose.infra.yml up -d

# Push database schema
pnpm db:push

# Start development
pnpm dev
```

### Deploy an Agent

1. Open `http://localhost:3000`
2. Connect your wallet (SIWS)
3. Create an embedded wallet via Privy
4. Select a persona (Degen / CFO / Quant / Custom)
5. Describe your strategy in plain English
6. Set risk limits
7. Choose markets
8. Connect your LLM API key
9. Deploy

## Project Structure

```
srpnt/
├── apps/
│   ├── web/          # Next.js 15 frontend
│   ├── api/          # Hono API gateway
│   └── agent/        # Hermes agent runtime (Docker)
├── packages/
│   ├── db/           # Prisma schema + client
│   ├── config/       # Shared config
│   └── ui/           # Shared UI components
├── .env.example
├── docker-compose.yml
└── package.json
```

## Agent Runtime

The agent runs as a Docker container powered by Hermes Agent:

```bash
# Build agent image
pnpm agent:build

# Deploy locally
AGENT_ID=my-agent \
LLM_API_KEY=sk-... \
PRIVY_WALLET_ID=... \
docker compose -f apps/agent/docker-compose.yml up -d
```

## Security

- **Non-custodial**: SRPNT never holds private keys or user funds
- **Execution guardrails**: Hard risk limits enforced at middleware level
- **TEE-shielded wallets**: Privy server wallets via AWS Nitro Enclave
- **Scoped permissions**: Agent wallets can trade but cannot withdraw

## License

MIT
