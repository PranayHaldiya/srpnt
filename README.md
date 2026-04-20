# SRPNT — Agentic Perps Trading Platform

**Describe your strategy. Deploy your agent. Keep your keys.**

SRPNT is a non-custodial, AI-powered perpetual futures trading platform on Solana. Deploy Hermes Agent-powered trading agents that execute strategies 24/7 — with hard risk guardrails enforced at the execution middleware level.

## Tech Stack

| Layer | Technology |
|-------|-----------|
| Frontend | Next.js 15 + Tailwind CSS |
| API | Hono on Node.js |
| Agent Framework | Hermes Agent (Python) |
| Perps DEX | Jupiter Perps |
| Wallet | Solana SIWS + Privy (TEE-shielded server wallets) |
| Database | PostgreSQL (Neon or Docker) |
| Cache | Redis (Upstash or Docker) |
| RPC | Helius / public Solana RPC |

## Repository Layout

```
srpnt/
├── apps/
│   ├── web/          # Next.js 15 frontend
│   ├── api/          # Hono API server
│   └── agent/        # Hermes agent runtime (Docker)
├── packages/
│   ├── db/           # Prisma schema + client
│   ├── config/       # Shared constants (personas, markets, risk)
│   └── ui/           # Shared UI components
├── scripts/          # Utilities (db-doctor)
├── .env.example
├── docker-compose.infra.yml
└── PRD.md
```

## Prerequisites

- Node.js 20+
- pnpm 9+
- Docker Desktop (for agent runtime and optional local Postgres/Redis)
- Python 3.11+ (only if developing the agent runtime directly)

## Quick Start

```bash
# Install dependencies
pnpm install

# Copy environment variables
cp .env.example .env
# Fill in DATABASE_URL, DIRECT_URL, JWT_SECRET, ENCRYPTION_KEY
```

### Option A: Neon + Upstash (no Docker needed for DB)

```bash
# Set DATABASE_URL and DIRECT_URL to your Neon connection strings in .env
# Set UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN if using Redis features
pnpm db:generate
pnpm db:push
pnpm db:seed
pnpm dev
```

### Option B: Local Docker Postgres + Redis

```bash
pnpm infra:up          # Starts Postgres on :5433 + Redis on :6379
pnpm db:generate
pnpm db:push
pnpm db:seed
pnpm dev
```

### Deploy an Agent

1. Open `http://localhost:3000`
2. Connect your Solana wallet (Phantom, Solflare)
3. Select a persona (Degen / CFO / Quant / Custom)
4. Describe your strategy in plain English
5. Set hard risk limits
6. Choose markets (SOL-PERP, BTC-PERP, ETH-PERP)
7. Enter your LLM API key (OpenAI, Anthropic, OpenRouter, DeepSeek)
8. Deploy — agent starts in paper trading mode

## Service Endpoints

| Service | URL |
|---------|-----|
| Web app | `http://localhost:3000` |
| API | `http://localhost:4000` |
| Docker Postgres | `localhost:5433` |
| Docker Redis | `localhost:6379` |

## Common Commands

```bash
pnpm dev               # Start web + API in dev mode
pnpm typecheck         # TypeScript check across all packages
pnpm infra:up          # Start Docker Postgres + Redis
pnpm infra:down        # Stop Docker infrastructure
pnpm db:push           # Push Prisma schema to database
pnpm db:seed           # Seed demo data
pnpm db:doctor         # Diagnose database connectivity
pnpm db:studio         # Open Prisma Studio
pnpm agent:build       # Build agent Docker image
```

## Agent Runtime

The agent runs as a Docker container powered by Hermes Agent Framework:

```bash
# Build agent image
pnpm agent:build

# Agents are started/stopped from the web UI.
# The API orchestrates Docker containers automatically.
# For manual runs, see apps/agent/.env.agent.example
```

## Security

- **Non-custodial**: SRPNT never holds private keys or user funds
- **Execution guardrails**: Hard risk limits enforced at middleware level, LLM cannot override
- **Two-level enforcement**: Prompt-level (LLM self-compliance) + execution-level (pre-sign validation)
- **Scoped permissions**: Agent wallets can trade but cannot withdraw
- **Encrypted secrets**: LLM API keys encrypted at rest, decrypted only inside agent runtime

## Current Constraints

- The API runs on Node.js (not Cloudflare Workers) because it orchestrates Docker containers via `child_process`
- Paper trading mode only for MVP — live trading requires 7-day paper history
- `wrangler.toml` is present for future Worker deployment but is not the primary dev path

## License

MIT
