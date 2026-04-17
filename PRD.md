# Serpent — Agentic Perps Trading Platform
## Product Requirements Document v1.0

---

## 1. Overview

**Serpent** is a non-custodial, agentic trading platform for perpetual futures on Solana. Users describe trading strategies in plain English — guided by pre-made persona templates — and deploy AI agents powered by the **Hermes Agent Framework** that autonomously execute trades on **Jupiter Perps** using **Privy-embedded server wallets**. The platform never holds private keys or user funds.

**Tagline:** *Describe your strategy. Deploy your agent. Keep your keys.*

**Core Principle — Non-Custodial:**
Serpent deploys zero on-chain programs. All trading happens through Jupiter's audited on-chain perps program. Agent server wallets are created via **Privy** (TEE-shielded, Shamir-split keys) and are scoped to trading operations only. Funds never flow through Serpent infrastructure.

---

## 2. Problem Statement

- Retail traders lack the time or discipline to monitor perps markets 24/7
- Existing bots require rigid rule-based configuration or coding knowledge
- Custodial platforms force users to surrender private keys, creating counterparty risk
- No platform lets users describe strategies in plain English and deploy autonomous agents with enforceable risk guardrails on Solana perps
- Drift Protocol — the previous market leader — was exploited in April 2026 and is now defunct

---

## 3. Target Users

| Persona | Description | Needs |
|---------|-------------|-------|
| **Delegator** | Has capital, no time. Wants to "set and forget." | Pre-made templates, strict risk limits, TG notifications |
| **Tinkerer** | Has ideas, some trading knowledge. Wants to customize. | Plain-English strategy editor, paper trading to validate |
| **Quant-curious** | Technical but new to Solana. Wants programmatic control. | API access, BYO LLM, quant persona templates |
| **Agent Builder** | Wants to publish agents for others to discover. | Public agent listing, performance track record, forking |

---

## 4. Technical Stack

| Layer | Technology | Notes |
|-------|-----------|-------|
| **Frontend** | Next.js 15 (App Router) + Tailwind CSS + shadcn/ui | SSG/SSR, RSC |
| **API Gateway** | Hono (Edge-runtime) | Fast, TypeScript-native |
| **Database** | PostgreSQL (Neon) + Redis (Upstash) | Agents/trades relational, sessions/cache Redis |
| **Agent Framework** | Hermes Agent (Python, v0.9+) | Model-agnostic, MCP tools, skills, memory |
| **Perps DEX** | Jupiter Perpetual Exchange | Oracle-based, JLP pool, up to 100x leverage |
| **Wallet** | Privy (`@privy-io/server-auth`) | TEE-shielded server wallets, Shamir-split, no key export |
| **Solana RPC** | Helius (default) / Triton (low-latency) | BYO API key |
| **Agent Hosting** | Helius Node Engine / Railway / Local Docker | User's choice |
| **Auth** | Solana SIWS (Sign-In With Solana) + Privy | Wallet = identity |
| **Notifications** | Hermes native Telegram integration | Per-trade + risk events |
| **L LM** | BYO (OpenAI, Anthropic, OpenRouter, DeepSeek, custom) | Direct to provider, no proxy |

---

## 5. Strategy Personas

Users describe strategies in plain English, guided by pre-made templates. Each persona bundles a system prompt archetype, default risk parameters, leverage range, and trading style.

### 5.1 Persona Templates

| Persona | System Prompt Archetype | Default Risk Profile | Trading Style |
|---------|------------------------|---------------------|---------------|
| **Degen** | "High-conviction, momentum-chasing. Ape first, ask questions never." | Max 10% per trade, 50% daily drawdown, 5x–50x leverage | Aggressive, high-frequency, momentum signals |
| **CFO** | "Capital preservation first. Protect the treasury at all costs." | Max 2% per trade, 10% weekly drawdown, 1x–3x leverage | Low-leverage hedging, BTC/ETH/SOL only |
| **Quant** | "Edge or nothing. Every trade has a statistical basis." | Max 5% per trade, 25% monthly drawdown, 1x–10x leverage | Mean-reversion, funding-rate arbitrage, spread detection |
| **Custom** | User writes their own system prompt and risk parameters | User-defined | User-defined |

### 5.2 Prompt Architecture

Every agent's final system prompt is composed of:

```
[Persona System Prompt — e.g., "You are a Degen trader..."]
+
[User's Strategy Description — plain English edits in rich text editor]
+
[HARD GUARDRAILS — platform-injected, execution-enforced, non-overridable]
  - max_position_pct: X% of portfolio
  - max_leverage: Yx
  - allowed_markets: [SOL-PERP, BTC-PERP, ETH-PERP]
  - daily_drawdown_limit: Z%
  - max_open_positions: N
  - cooldown_after_loss_min: M
  - forbidden_actions: [withdrawal, transfer, account_modify]
```

**Two-level enforcement:**
1. **Prompt-level** — guardrails written into system prompt for LLM self-compliance
2. **Execution-level** — middleware intercepts every order request *before* signing and rejects any that violate hard limits. LLM cannot override these.

### 5.3 UX Flow

1. User selects a persona (or Custom)
2. Persona pre-fills: system prompt, risk limits, leverage range, allowed pairs
3. User edits strategy in a dark-themed rich text editor (monospace, code-block styled)
4. Live preview of the final system prompt shown side-by-side
5. User sets hard risk limits via visual gauges (e.g., "You're allowing up to 15% daily drawdown")
6. User reviews and confirms before deployment

---

## 6. Wallet Architecture

### 6.1 Two Wallet Options

**Option A — Bring Your Own Wallet (BYOW)**
- User connects an existing Solana wallet via browser extension (Phantom, Solflare, Backpack, Coinbase Wallet)
- User signs a message authorizing the Serpent platform to act on their behalf
- Authorization is scoped: trading only, no withdrawals
- Works with any wallet supporting Sign-In With Solana (SIWS)

**Option B — Create Embedded Server Wallet (Recommended for Agents)**
- Serpent creates a **Privy server wallet** for the user via `@privy-io/server-auth`
- Keys are generated inside AWS Nitro Enclave (TEE); entropy is Shamir-split into enclave share + auth share
- **Private keys are never accessible to Serpent's application servers**
- The embedded wallet is used as the **agent's operational wallet** — it holds the USDC collateral for trading
- User retains ultimate control: can export/revoke via Privy dashboard

### 6.2 Privy Server Wallet Flow

```
1. User authenticates (SIWS or social login)
2. Serpent calls Privy API: POST /v1/wallets (chain_type: 'solana', owner: user_id)
3. Privy creates wallet inside TEE, returns wallet_id (never returns raw key)
4. Agent runtime requests signatures via Privy SDK:
   - Privy verifies authorization_context (server-side P-256 key)
   - TEE reconstructs wallet key temporarily, signs transaction
   - Signed tx returned to agent runtime
   - Key never leaves TEE, never stored plaintext
5. Agent uses signed txs to interact with Jupiter Perps program directly
```

### 6.3 Fund Management

- User deposits USDC into their Jupiter Perps account *directly* (not through Serpent)
- Serpent's embedded wallet only holds the minimum required for the agent's configured position sizes
- Serpent cannot initiate withdrawals — only the user's direct wallet can withdraw from Jupiter
- Agent's Privy wallet has **no withdrawal permissions** to external addresses — only Jupiter Perps program interactions

### 6.4 Scoped Permissions Model

| Action | User Wallet | Agent Wallet (Privy) | Jupiter Program |
|--------|-------------|---------------------|-----------------|
| Deposit USDC to Jupiter | ✅ | ✅ (via Privy) | Receives funds |
| Open/close perp positions | ❌ | ✅ (via Privy) | Executes trade |
| Withdraw from Jupiter | ✅ | ❌ | Releases funds |
| Modify agent permissions | ✅ | ❌ | N/A |
| Revoke agent access | ✅ | ❌ | N/A |

---

## 7. BYO LLM API

Serpent agents are powered by the Hermes Agent Framework, which is model-agnostic. Users bring their own LLM API key.

### 7.1 Supported Providers

| Provider | Config Key | Notes |
|----------|-----------|-------|
| OpenAI | `OPENAI_API_KEY` | GPT-4o, o1, o3, o4-mini |
| Anthropic | `ANTHROPIC_API_KEY` | Claude 3.5/4 Sonnet, Opus, Haiku |
| OpenRouter | `OPENROUTER_API_KEY` | 200+ models, recommended for flexibility |
| DeepSeek | `DEEPSEEK_API_KEY` | Cost-effective reasoning models |
| Custom endpoint | `LLM_BASE_URL` + `LLM_API_KEY` | Any OpenAI-compatible API |

### 7.2 Configuration UX

- Settings page with provider selector dropdown + API key input
- "Test Connection" button sends a minimal probe request, displays latency + validity
- Per-agent model override: assign different models to different agents (e.g., GPT-4o for Degen, Claude for Quant)
- Estimated cost calculator based on agent activity frequency and model pricing
- API keys encrypted with AES-256-GCM before storage; decrypted only inside the agent runtime

---

## 8. BYO Deployment Infrastructure

Users choose where their Hermes agent runtime is hosted. Serpent handles the orchestration.

### 8.1 Hosting Options

| Provider | Integration | Notes |
|----------|------------|-------|
| **Helius Node Engine** | Agent deployed as Helius-managed container | Solana-native, WebSocket support, yellowstone gRPC |
| **Railway** | Docker-based deployment via Railway API | Auto-scaling, environment variables, easy dashboard |
| **Self-hosted** | Docker Compose template provided | Full control, local development |

### 8.2 Deployment Flow

1. User provides their Helius API key or Railway API token in Settings
2. Serpent provisions a Docker container with:
   - Hermes Agent runtime (Python)
   - User's LLM API key (injected as env var, encrypted at rest)
   - Jupiter Perps MCP tools (drift-style trading tools)
   - Risk guard middleware
   - Telegram bot credentials
3. Agent connects to Jupiter Perps via the user's Helius RPC endpoint
4. User monitors status (running/stopped/error) from the dashboard
5. One-click restart/start/stop from dashboard UI

---

## 9. Risk Management

### 9.1 Hard Limits (Execution-Enforced)

These limits are enforced at the middleware layer — the agent's LLM cannot override them regardless of system prompt instructions.

| Parameter | Description | Default (Degen / CFO / Quant) |
|-----------|-------------|-------------------------------|
| `max_position_pct` | Max % of portfolio per position | 10% / 2% / 5% |
| `max_leverage` | Max leverage multiplier | 50x / 3x / 10x |
| `daily_drawdown_pct` | Max daily loss before pause | 50% / 10% / 25% |
| `weekly_drawdown_pct` | Max weekly loss before pause | — / 20% / 40% |
| `max_open_positions` | Simultaneous open positions | 3 / 2 / 5 |
| `max_order_size_usd` | Absolute USD cap per order | $5,000 / $1,000 / $10,000 |
| `cooldown_after_loss_min` | Minutes to wait after a losing trade | 5 / 60 / 15 |
| `allowed_markets` | Whitelist of Jupiter perp markets | SOL, BTC, ETH / BTC, ETH / All |
| `forbidden_markets` | Blacklist (overrides allowed) | Memecoins / None / Speculative tier |

### 9.2 Soft Limits (Prompt-Enforced)

The agent's LLM is instructed to consider these preferences but self-enforces through the system prompt.

| Parameter | Description |
|-----------|-------------|
| Preferred leverage range | e.g., "Prefer 3x–10x unless momentum signal is strong" |
| Stop-loss % | e.g., "Exit if position is down 3%" |
| Take-profit % | e.g., "Take profit at 10–20% unless strong trend" |
| Trading hours (UTC) | e.g., "Avoid trading between 02:00–06:00 UTC" |

### 9.3 Circuit Breakers

| Trigger | Action | Notification |
|---------|--------|-------------|
| Daily drawdown limit hit | Agent auto-paused | TG Critical |
| 3 consecutive rejected orders | Agent enters 15-min cooldown | TG High |
| Jupiter oracle stale (>30s) | Agent stops new orders, hedges existing | TG Critical |
| Agent runtime crash | Auto-restart within 60s, max 3 retries | TG High |
| RPC endpoint failure | Agent pauses, switches to backup Helius endpoint | TG High |

---

## 10. Trading Pairs

Jupiter Perps currently supports three markets. Users select which their agent may trade.

### 10.1 Available Markets

| Market | Long Collateral | Short Collateral | Max Leverage | Oracle |
|--------|---------------|-----------------|-------------|--------|
| **SOL-PERP** | SOL | USDC | 100x | Edge by Chaos Labs |
| **ETH-PERP** | wETH | USDC | 100x | Edge by Chaos Labs |
| **BTC-PERP** | wBTC | USDC | 100x | Edge by Chaos Labs |

### 10.2 Market Selector UX

- Searchable market browser showing current price, 24h volume, funding rate, open interest
- Quick-select presets:
  - **Top 3:** SOL, BTC, ETH (default for most personas)
  - **ETH-only:** Ethereum-centric pairs only
  - **BTC-alts:** BTC + ETH + SOL
  - **Custom:** User picks from list
- Market details expandable panel with live data from Jupiter API

---

## 11. Agent Visibility

Agents can be published or kept private. Visibility is set at creation and changeable anytime.

| Mode | Description |  | Discoverable |
|------|-------------|-------------|-------------|
| **Private** | Only the creator sees this agent | No | No |
| **Unlisted** | Accessible via direct URL only | No | No (shareable link) |
| **Public** | Listed in the Serpent agent  | Yes | Yes |

### 11.1 Public Agent Profile

- Strategy description (sanitized — no API keys, wallet addresses, or position sizes)
- Persona badge
- Performance metrics: PnL %, win rate, Sharpe ratio, max drawdown, avg trade duration
- Risk parameters (displayed as read-only, non-editable by visitors)
- Allowed trading pairs
- Runtime stats: days active, total trades
- "Fork this Agent" button — clones the strategy config, persona, and risk settings; visitor deploys with their own wallet, LLM, and capital


---

## 12. Telegram Notifications

Every deployed agent streams notifications to the owner's Telegram via Hermes's native platform integration.

### 12.1 Notification Types

| Event | Content | Priority |
|-------|--------|----------|
| Order submitted | Market, side, size, leverage, expected entry | Info |
| Order filled | Fill price, fees, slippage | Info |
| Position closed | PnL (%), duration, exit reason (TP/SL/manual) | Info |
| Stop-loss triggered | Loss amount, remaining balance | High |
| Take-profit hit | Profit amount, position duration | High |
| Drawdown warning | Current drawdown vs limit, % used | High |
| Circuit breaker triggered | Agent paused, reason, required action | Critical |
| Agent started/stopped | Status change, uptime | Info |
| Daily summary | Day PnL, open positions, portfolio value, win rate | Low |
| Weekly report | Performance chart, Sharpe, max drawdown | Low |

### 12.2 Privacy

TG notifications contain **no sensitive data**:
- No wallet addresses (uses internal ID)
- No API keys or secrets
- No absolute position sizes — displayed as % of portfolio
- No raw USD amounts — relative metrics only

### 12.3 Setup Flow

1. User clicks "Connect Telegram" in Settings
2. Serpent bot (@SerpentTradingBot) generates a unique pairing code
3. User sends the code to the bot via DM
4. Bot confirms pairing, stores `telegram_chat_id` linked to user account
5. All agents belonging to the user now push notifications to that TG chat

---

## 13. Paper Trading / Live Trading

Every agent has a mode toggle. Paper is the default for new agents.

### 13.1 Mode Comparison

| Feature | Paper Trading | Live Trading |
|---------|-------------|-------------|
| Execution | Simulated against live oracle prices | Real orders on Jupiter Perps |
| Funds | Virtual balance (default $10,000) | Real USDC in Jupiter account |
| Order fees | Simulated (0.06% base) | Real Jupiter fees |
| Funding rates | Real-time funding rate applied | Real funding rate applied |
| Slippage | Configurable model (fixed bps) | Oracle execution, price impact fee |
| PnL tracking | Virtual portfolio | Real portfolio |
| Notifications | All events | All events |

### 13.2 Paper Trading Engine

- Uses Jupiter's live oracle prices (Edge, Chainlink, Pyth fallback)
- Simulates fills at oracle price with configurable slippage (default 2 bps)
- Applies real funding rates hourly
- Tracks virtual PnL, win rate, drawdown identically to live mode
- No on-chain transactions submitted
- One-click "Go Live" button available after minimum **7-day paper history**

### 13.3 Transition Guard (Paper → Live)

Paper → Live requires **ALL** of:
- [ ] 7+ consecutive days of paper trading history
- [ ] User explicitly confirms risk disclosure
- [ ] User confirms their Jupiter account has deposited USDC
- [ ] Agent wallet delegation to Jupiter confirmed on-chain

Live → Paper is always allowed (instant, no confirmation required; stops real trading, preserves history)

---

## 14. Integrated Dashboard

Single-page dashboard showing all deployed agents with real-time data.

### 14.1 Agent Cards (Grid View)

- Agent name, persona badge, mode badge (PAPER / LIVE), status dot (🟢 running / 🟡 paused / 🔴 stopped / ⚠️ error)
- 24h PnL (%), total PnL (%), win rate %
- Current positions: pair, side, size, leverage, unrealized PnL
- Sparkline of portfolio value over 7 days
- Quick actions: Start / Stop / Pause / View

### 14.2 Global Portfolio View

- Total portfolio value across all agents
- Aggregate PnL chart: 1D / 7D / 30D / All-time
- Asset allocation breakdown (by agent, by market)
- Risk exposure heatmap: color-coded grid (by market, by agent)

### 14.3 Agent Detail Page

- Full trade history with filters: date range, market, side, status, PnL
- Performance analytics: Sharpe ratio, Sortino ratio, max drawdown, avg trade duration, avg holding time
- Live log stream from Hermes agent runtime (SSE, filterable by level: DEBUG / INFO / WARN / ERROR)
- Risk limit utilization bars: % of daily drawdown used, % of max positions used, % of order size limit used
- Action buttons: Start / Stop / Pause, Switch Mode, Edit Strategy, View on Jupiter

### 14.4 Comparison View

- Side-by-side comparison of up to 4 agents
- Metrics table: PnL, win rate, Sharpe, max drawdown, leverage used, trades/day
- Benchmark toggle: compare against SOL buy-and-hold, BTC buy-and-hold
- Risk-adjusted return scatter plot (x-axis: volatility, y-axis: return)

---

## 15. OpenCode-Themed UI

The interface follows the **OpenCode** design language — terminal-inspired, dark, data-dense.

### 15.1 Design Tokens

| Token | Value | Usage |
|-------|-------|-------|
| Background | `#0D0D0D` | Base layer |
| Surface | `#1A1A2E` / `#16213E` | Cards, panels |
| Primary accent | `#7B2FF7` | CTAs, active states, links |
| Secondary accent | `#00F0FF` | Highlights, data callouts |
| Success | `#00FF88` | Positive PnL, filled orders |
| Error | `#FF3366` | Negative PnL, errors, stops |
| Warning | `#FFAA00` | Drawdown warnings, pauses |
| Text primary | `#E0E0E0` | Body text |
| Text muted | `#888888` | Labels, metadata |
| Code font | `JetBrains Mono` | All numbers, addresses, strategy editor |
| Body font | `Inter` / `Geist` | Headings, UI labels |

### 15.2 UI Principles

- Terminal-inspired layout with monospace headers and data
- Dark editor with syntax-like highlighting for strategy text (trading terms highlighted)
- Status indicators: colored dots (🟢 🟡 🔴 ⚠️) — never emojis in data-heavy contexts
- Command palette (Cmd+K): quick actions — deploy agent, switch mode, view trades, open market
- Glassmorphism panels on dark backgrounds with subtle borders
- Glowing `box-shadow` on active/live elements (violet glow)
- Minimal chrome, maximum data density
- ASCII-art style loading states and empty states ("No agents yet. Deploy your first agent.")
- Responsive: desktop-first, mobile-functional

---

## 16. Technical Architecture

### 16.1 System Architecture

```
┌──────────────────────────────────────────────────────────────────┐
│                         Serpent Platform                          │
│                                                                   │
│  ┌────────────┐  ┌──────────────┐  ┌────────────┐  ┌─────────┐ │
│  │  Next.js  │  │  API Gateway │  │   Agent    │  │   TG    │ │
│  │  Frontend │◀▶│    (Hono)    │◀▶│  Manager   │◀▶│  Bot    │ │
│  │  (App)    │  │  Edge-runtime│  │  Service   │  │ Handler │ │
│  └────────────┘  └──────────────┘  └────────────┘  └─────────┘ │
│        │                │                │                │       │
│  ┌─────▼──────┐  ┌─────▼─────┐  ┌─────▼──────┐  ┌─────▼────┐  │
│  │   Helius   │  │ Postgres  │  │  Hermes    │  │ Telegram │  │
│  │   (RPC)    │  │ + Redis   │  │  Agent     │  │  Bot API │  │
│  │            │  │           │  │  Runtimes  │  │          │  │
│  └────────────┘  └───────────┘  └─────┬──────┘  └──────────┘  │
│                                       │                         │
│                    ┌──────────────────┼──────────────────┐     │
│                    ▼                  ▼                  ▼      │
│              ┌──────────┐     ┌────────────┐     ┌──────────┐  │
│              │  Helius   │     │  Railway   │     │  Local   │  │
│              │  Node     │     │  Docker    │     │  Docker  │  │
│              │  Engine   │     │  Deploy    │     │  Compose │  │
│              └──────────┘     └────────────┘     └──────────┘  │
│                                                                   │
│  ┌────────────────────────────────────────────────────────────┐  │
│  │                   External Services                        │  │
│  │  Jupiter Perps    Privy Cloud      LLM Providers          │  │
│  │  (on-chain prog)  (TEE wallets)   (OpenAI/Anthropic/...)  │  │
│  └────────────────────────────────────────────────────────────┘  │
└──────────────────────────────────────────────────────────────────┘
```

### 16.2 Database Schema

```sql
-- Users
CREATE TABLE users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  solana_pubkey TEXT UNIQUE NOT NULL,
  display_name TEXT,
  telegram_chat_id TEXT,
  privy_wallet_id TEXT,
  privy_authorization_key_pubkey TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- Agent Configurations
CREATE TABLE agents (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  persona TEXT NOT NULL CHECK (persona IN ('degen', 'cfo', 'quant', 'custom')),
  system_prompt TEXT NOT NULL,
  visibility TEXT NOT NULL DEFAULT 'private' CHECK (visibility IN ('private', 'unlisted', 'public')),
  mode TEXT NOT NULL DEFAULT 'paper' CHECK (mode IN ('paper', 'live')),
  status TEXT NOT NULL DEFAULT 'stopped' CHECK (status IN ('running', 'paused', 'stopped', 'error')),
  privy_wallet_id TEXT NOT NULL,

  -- LLM Config (encrypted)
  llm_provider TEXT NOT NULL,
  llm_api_key_encrypted TEXT NOT NULL,
  llm_model TEXT NOT NULL,

  -- Deployment
  hosting_provider TEXT CHECK (hosting_provider IN ('helius', 'railway', 'local')),
  hosting_api_key_encrypted TEXT,
  runtime_container_id TEXT,
  runtime_endpoint TEXT,

  -- Risk Parameters
  max_position_pct NUMERIC(5,2) DEFAULT 10.00,
  max_leverage INTEGER DEFAULT 20,
  daily_drawdown_pct NUMERIC(5,2) DEFAULT 15.00,
  weekly_drawdown_pct NUMERIC(5,2) DEFAULT 25.00,
  max_open_positions INTEGER DEFAULT 5,
  max_order_size_usd NUMERIC DEFAULT 10000,
  cooldown_after_loss_min INTEGER DEFAULT 30,

  -- Market permissions
  allowed_markets TEXT[] DEFAULT '{"SOL-PERP", "BTC-PERP", "ETH-PERP"}',

  -- Paper trading
  paper_balance NUMERIC DEFAULT 10000.00,
  paper_start_date TIMESTAMPTZ,

  -- Computed
  total_pnl NUMERIC DEFAULT 0,
  win_rate NUMERIC DEFAULT 0,
  sharpe_ratio NUMERIC,
  max_drawdown NUMERIC DEFAULT 0,

  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- Trades
CREATE TABLE trades (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  agent_id UUID REFERENCES agents(id) ON DELETE CASCADE,
  mode TEXT NOT NULL CHECK (mode IN ('paper', 'live')),
  market TEXT NOT NULL,
  side TEXT NOT NULL CHECK (side IN ('long', 'short')),
  order_type TEXT NOT NULL CHECK (order_type IN ('market', 'limit')),
  size_usd NUMERIC NOT NULL,
  leverage INTEGER NOT NULL,
  entry_price NUMERIC NOT NULL,
  exit_price NUMERIC,
  realized_pnl NUMERIC,
  fees NUMERIC DEFAULT 0,
  jupiter_tx_signature TEXT,
  status TEXT NOT NULL CHECK (status IN ('pending', 'filled', 'cancelled', 'liquidated')),
  rejection_reason TEXT,
  closed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- Portfolio Snapshots (for charts)
CREATE TABLE portfolio_snapshots (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  agent_id UUID REFERENCES agents(id) ON DELETE CASCADE,
  mode TEXT NOT NULL,
  total_value_usd NUMERIC NOT NULL,
  unrealized_pnl NUMERIC NOT NULL,
  margin_used NUMERIC NOT NULL,
  open_positions_count INTEGER NOT NULL,
  recorded_at TIMESTAMPTZ DEFAULT NOW()
);

-- Risk Events
CREATE TABLE risk_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  agent_id UUID REFERENCES agents(id) ON DELETE CASCADE,
  event_type TEXT NOT NULL CHECK (event_type IN (
    'drawdown_warning', 'circuit_breaker', 'order_rejected',
    'leverage_breach', 'cooldown_triggered', 'oracle_stale', 'runtime_error'
  )),
  details JSONB NOT NULL,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- Indexes
CREATE INDEX idx_agents_user ON agents(user_id);
CREATE INDEX idx_trades_agent ON trades(agent_id, created_at DESC);
CREATE INDEX idx_snapshots_agent ON portfolio_snapshots(agent_id, recorded_at DESC);
CREATE INDEX idx_risk_events_agent ON risk_events(agent_id, created_at DESC);
```

### 16.3 API Design

**Base URL:** `api.serpent.trade/v1`

| Method | Endpoint | Description |
|--------|----------|-------------|
| **Auth** | | |
| POST | `/auth/siws/challenge` | Get SIWS challenge message |
| POST | `/auth/siws/verify` | Verify wallet signature, issue JWT |
| GET | `/auth/privy/wallet` | Get user's Privy wallet status |
| POST | `/auth/privy/create-wallet` | Create a Privy server wallet for agent |
| **Agents** | | |
| GET | `/agents` | List user's agents |
| POST | `/agents` | Create agent |
| GET | `/agents/:id` | Get agent details |
| PATCH | `/agents/:id` | Update agent config |
| DELETE | `/agents/:id` | Delete agent |
| POST | `/agents/:id/start` | Start agent runtime |
| POST | `/agents/:id/stop` | Stop agent runtime |
| POST | `/agents/:id/pause` | Pause agent |
| PATCH | `/agents/:id/mode` | Switch paper ↔ live |
| GET | `/agents/:id/trades` | Trade history |
| GET | `/agents/:id/performance` | Performance metrics |
| GET | `/agents/:id/logs` | Live log stream (SSE) |
| GET | `/agents/:id/risk-status` | Current risk utilization |

| **Markets** | | |
| GET | `/markets` | List Jupiter perp markets |
| GET | `/markets/:symbol` | Market details, funding, OI |
| **Config** | | |
| PUT | `/config/llm` | Set LLM provider + key (encrypted) |
| PUT | `/config/hosting` | Set hosting provider + key |
| POST | `/config/telegram/pair` | Generate TG pairing code |
| GET | `/config/telegram/status` | Check TG pairing status |
| **Notifications** | | |
| GET | `/notifications/preferences` | Get notification preferences |
| PUT | `/notifications/preferences` | Update notification preferences |

### 16.4 Hermes Agent Integration

**Runtime Structure:**
```
serpent-agent/
├── Dockerfile
├── docker-compose.yml
├── hermes.yaml              # Hermes agent config
├── skills/
│   ├── jupiter-perps/       # Jupiter trading MCP tool
│   │   ├── skill.toml
│   │   └── server.py         # MCP server for Jupiter Perps
│   └── risk-guard/          # Risk enforcement MCP tool
│       ├── skill.toml
│       └── server.py         # Pre-signing validation middleware
├── config/
│   ├── persona.toml         # Persona-specific system prompt fragments
│   ├── risk.toml            # Hard risk limits (from DB)
│   └── markets.toml         # Allowed markets
└── entrypoint.sh            # Boot: load keys → start Hermes → register tools
```

**Hermes MCP Tools:**

| Tool | Description |
|------|-------------|
| `jupiter_get_positions` | Get current open perp positions |
| `jupiter_place_order` | Submit open/close order (passes risk guard) |
| `jupiter_cancel_order` | Cancel open limit order |
| `jupiter_get_market_info` | Get market data: price, funding, OI |
| `jupiter_get_account_info` | Get account balance, margin, unrealized PnL |
| `jupiter_get_funding_rates` | Current and historical funding rates |
| `risk_check_order` | Pre-flight validation against hard limits |
| `risk_get_status` | Current risk utilization (drawdown %, positions %) |

**Execution Pipeline:**
```
LLM decides to trade
  → Calls jupiter_place_order MCP tool
  → risk_check_order validates:
      REJECTED: Return reason to LLM, log risk_event, skip
      APPROVED: Proceed
  → Build Jupiter Perps instruction via @jup-ag/api
  → Request signature from Privy (agent's server wallet):
      Privy TEE verifies auth_context
      TEE signs transaction
      Signed tx returned (key never leaves TEE)
  → Submit signed tx to Solana via Helius RPC
  → Confirm transaction
  → Record trade in Postgres
  → Push TG notification
  → Return result to LLM
```

### 16.5 Paper Trading Engine

```python
class PaperTradingEngine:
    def __init__(self, agent_config):
        self.balance = agent_config.paper_balance
        self.positions = {}
        self.slippage_bps = 2  # configurable

    async def place_order(self, market, side, size_usd, leverage):
        oracle_price = await self.get_jupiter_oracle_price(market)
        fill_price = oracle_price * (1 + self.slippage_bps / 10000)

        position = {
            'market': market, 'side': side,
            'size_usd': size_usd, 'leverage': leverage,
            'entry_price': fill_price,
            'fees': size_usd * leverage * 0.0006  # 0.06% base fee
        }
        self.positions[market] = position

        await self.record_trade(position, mode='paper')
        await self.push_tg_notification('order_filled', position)
        return position

    async def get_jupiter_oracle_price(self, market):
        # Fetch from Jupiter API: GET /perp/oracle-price?market={market}
        # Use Edge oracle (primary), fallback to Chainlink/Pyth
        pass

    def apply_funding(self):
        # Apply real-time funding rate hourly
        for pos in self.positions.values():
            funding = pos['size_usd'] * self.get_funding_rate(pos['market'], pos['side'])
            pos['unrealized_pnl'] -= funding
```

---

## 17. Security Architecture

| Threat | Mitigation |
|--------|-----------|
| Agent keypair theft | Privy TEE: keys never leave enclave, Shamir-split entropy |
| LLM prompt injection | Execution middleware enforces hard limits regardless of prompt |
| Jupiter program exploit | No custom on-chain code; Jupiter's audited program is the only tx destination |
| API key leakage | AES-256-GCM encryption, per-user derived keys, zero logging |
| Agent runaway trading | Circuit breakers, drawdown limits, max position caps — all enforced pre-sign |
| Withdrawal drain | Agent Privy wallet has no authority to withdraw from Jupiter; only Jupiter program can move funds from positions |
| Frontend compromise | Non-custodial design: no Serpent code path can access user funds |
| Privy TEE compromise | 2-of-2 Shamir: both enclave share + auth share required; auth share requires valid credentials |
| Runtime container escape | Agent runtime isolated in Docker, no privileged mode, network sandboxed |

---

## 18. User Stories & Acceptance Criteria

### Epic 1 — Agent Creation

- **US-1.1:** User selects a persona → system prompt, risk limits, and leverage pre-fill. All values editable. (AC: Degen/CFO/Quant/Custom all available)
- **US-1.2:** User describes strategy in plain English → live preview of final system prompt shown side-by-side. (AC: Dark-themed editor, monospace, trading terms highlighted)
- **US-1.3:** User sets hard risk limits via visual gauges → cannot deploy without confirming limits. (AC: All hard parameters configurable)

### Epic 2 — Wallet & Funds

- **US-2.1:** User connects existing wallet via SIWS → no passwords needed. (AC: Phantom, Solflare, Backpack, Coinbase Wallet supported)
- **US-2.2:** User creates embedded server wallet via Privy → keys never exposed to Serpent. (AC: TEE-shielded, Shamir-split, export requires auth)
- **US-2.3:** User deposits USDC to Jupiter directly → Serpent never touches funds. (AC: Deposit flow bypasses Serpent entirely)
- **US-2.4:** User revokes agent access instantly → Privy dashboard or Serpent UI. (AC: Revocation is immediate; agent runtime loses signing ability)

### Epic 3 — Deployment

- **US-3.1:** User brings own LLM API key → direct to provider, no proxy. (AC: OpenAI, Anthropic, OpenRouter, DeepSeek, custom endpoint)
- **US-3.2:** User chooses hosting → Helius, Railway, or self-hosted. (AC: API key → auto-deploy, no manual setup)
- **US-3.3:** New agent starts in paper mode → simulated fills against live oracle data. (AC: Performance metrics mirror live mode)
- **US-3.4:** User switches to live trading → requires 7d history + confirmation + funded Jupiter account. (AC: Explicit gate, one-click after requirements met)

### Epic 4 — Monitoring

- **US-4.1:** Dashboard shows all agents → real-time PnL, positions, status. (AC: Cards + portfolio view + detail page)
- **US-4.2:** TG notifications for all trade + risk events. (AC: No wallet addresses, no absolute sizes in messages)
- **US-4.3:** Live agent log stream → SSE, filterable, searchable history. (AC: Log level filters, full-text search)



## 19. Non-Functional Requirements

| Category | Requirement | Target |
|----------|-------------|--------|
| Dashboard load | First contentful paint | < 1.5s |
| Trade execution latency | Agent decision → Jupiter confirmation | < 5s |
| API p95 response | All endpoints | < 300ms |
| Agent uptime | Excluding Jupiter/RPC outages | 99.5% |
| Notification delivery | From on-chain confirm to TG | < 15s |
| Zero custody events | Serpent infrastructure compromise | 0 possible |
| API key encryption | Standard | AES-256-GCM, per-user key |
| Concurrent agents/user | Soft limit | 10 |
| WCAG accessibility | Core flows | AA |
| i18n architecture | English launch, i18n-ready | — |

---

## 20. Release Phases

### Phase 1 — MVP (8 weeks)
- Persona-based agent creation (Degen, CFO, Quant, Custom)
- Privy embedded server wallet creation + SIWS auth
- Paper trading mode only (simulated Jupiter oracle fills)
- BYO LLM (OpenAI + OpenRouter)
- Self-hosted Docker deployment only
- Basic dashboard (agent cards, PnL, positions)
- Telegram notifications
- Hard risk limits (execution-enforced)
- Market selection (SOL, BTC, ETH)

### Phase 2 — Live Trading + Multi-Host (6 weeks)
- Live trading on Jupiter Perps (with transition guard)
- Helius Node Engine + Railway hosting integration
- Advanced dashboard (comparison view, benchmarks, Sharpe)
- Agent visibility (public/unlisted/private)
- 
- Live log stream (SSE)

### Phase 3 — Scale (6 weeks)
- Additional LLM providers (Anthropic, DeepSeek, custom endpoint)
- Quant persona: funding-rate arbitrage, spread detection strategies
- Agent performance leaderboards
- Mobile-responsive dashboard
- Webhook notifications (beyond TG)
- Multi-agent portfolio optimization suggestions

---

## 21. Risks & Mitigations

| Risk | Likelihood | Impact | Mitigation |
|------|-----------|--------|-----------|
| Agent makes catastrophic trade (LLM hallucination) | Medium | Critical | Hard execution guardrails + circuit breakers at middleware layer |
| Jupiter Perps oracle manipulation | Low | Critical | Edge + Chainlink + Pyth triple oracle; 2-of-3 consensus |
| Privy TEE vulnerability | Very Low | Critical | Shamir 2-of-2; Privy has public security disclosures + audits |
| LLM API key exposure | Medium | High | Encrypted at rest, never logged, direct-to-provider (no proxy) |
| Hermes framework breaking change | Medium | Medium | Version-pinned container images; maintain compatibility fork |
| Solana network congestion | Medium | Medium | Priority fee management; agent graceful degradation with cooldown |
| Regulatory action on AI trading agents | Low | High | Paper-first launch; no investment advice framing; risk disclosures |

---

## 22. Success Metrics

| Metric | 3-Month Target |

|--------|---------------|
| Agents deployed | 500+ |
| Agents in live mode | 100+ |
| Total trades executed | 10,000+ |
| Average agent uptime | > 99% |
| User 30-day retention | > 40% |
| Marketplace forks | 50+ |
| TG notification delivery rate | > 99% |
| Zero custody violations | 0 incidents |

---

## 23. Jupiter Perps Reference

| Parameter | Value |
|-----------|-------|
| Program ID | `PERPHjGBqRHArX4DySjwM6UJHiR3sWAatqfdBS2qQJu` |
| JLP Mint | `27G8MtK7VtTcCHkpASjSDdkWWYfoqT6ggEuKidVJidD4` |
| Max Leverage | 100x (1.1x minimum) |
| Base Fee (open/close) | 0.06% |
| Markets | SOL-PERP, ETH-PERP, BTC-PERP |
| Collateral | USDC (shorts); SOL/ETH/BTC (longs) |
| Oracle | Edge by Chaos Labs (primary), Chainlink + Pyth (fallback) |
| Keeper model | 2 Jupiter-operated keepers; request-fulfillment tx flow |
| Fee distribution | 75% JLP holders, 25% Jupiter protocol |
| SDK | `@jup-ag/api` (TypeScript) |
| Docs | https://station.jup.ag/docs |

---

*Last updated: April 2026*
