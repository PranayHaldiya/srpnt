#!/bin/bash
set -euo pipefail

echo "SRPNT Agent starting..."
echo "    Agent ID: ${AGENT_ID:-unknown}"
echo "    Mode: ${AGENT_MODE:-paper}"
echo "    LLM: ${LLM_PROVIDER:-unknown}/${LLM_MODEL:-unknown}"

# ─── Create directories ────────────────────────────────────────────────────────
mkdir -p /app/data /app/logs /app/config /app/skills

# ─── Validate required environment variables ──────────────────────────────────
required_vars=("AGENT_ID" "LLM_API_KEY" "SOLANA_RPC_URL")
for var in "${required_vars[@]}"; do
  if [[ -z "${!var}" ]]; then
    echo "ERROR: $var is required but not set"
    exit 1
  fi
done

# ─── Expand allowed markets array ────────────────────────────────────────────
export ALLOWED_MARKETS="${ALLOWED_MARKETS:-SOL-PERP,BTC-PERP,ETH-PERP}"

# ─── Write effective config for risk guard ───────────────────────────────────
cat > /app/config/risk.toml << EOF
[limits]
max_position_pct = ${RISK_MAX_POSITION_PCT:-10}
max_leverage = ${RISK_MAX_LEVERAGE:-20}
daily_drawdown_pct = ${RISK_DAILY_DRAWDOWN_PCT:-15}
weekly_drawdown_pct = ${RISK_WEEKLY_DRAWDOWN_PCT:-25}
max_open_positions = ${RISK_MAX_OPEN_POSITIONS:-5}
max_order_size_usd = ${RISK_MAX_ORDER_SIZE_USD:-10000}
cooldown_after_loss_min = ${RISK_COOLDOWN_MIN:-15}

[limits.allowed_markets]
markets = ${ALLOWED_MARKETS//,/ }

[circuit_breaker]
max_consecutive_rejections = 3
pause_duration_minutes = 15
oracle_stale_seconds = 30

[paper]
enabled = ${AGENT_MODE:-paper} == "paper"
paper_balance = ${PAPER_BALANCE:-10000}
slippage_bps = 2
EOF

# ─── Write persona config ──────────────────────────────────────────────────────
cat > /app/config/persona.toml << EOF
[persona]
name = "${PERSONA_NAME:-Custom}"
system_prompt = """
${SYSTEM_PROMPT:-You are an autonomous trading agent executing a defined strategy.}
"""
EOF

# ─── Notify SRPNT API that agent is starting ─────────────────────────────────
if [[ -n "${AGENT_ID}" ]] && [[ -n "${API_JWT}" ]]; then
  curl -sf -X POST "${SRPNT_API_URL:-http://localhost:4000}/agents/${AGENT_ID}/start" \
    -H "Authorization: Bearer ${API_JWT}" \
    -H "Content-Type: application/json" \
    2>/dev/null || echo "Warning: Could not notify API of agent start"
fi

# ─── Log startup ──────────────────────────────────────────────────────────────
echo "SRPNT Agent runtime starting..."
echo "    Gateway: http://localhost:8642"
echo "    Allowed markets: ${ALLOWED_MARKETS}"
echo "    Max leverage: ${RISK_MAX_LEVERAGE:-20}x"
echo "    Mode: ${AGENT_MODE:-paper}"

# ─── Start execution skill as background process ──────────────────────────────
if command -v python &> /dev/null; then
  export SRPNT_API_URL="${SRPNT_API_URL:-http://localhost:4000}"
  export AGENT_ID="${AGENT_ID}"
  export AGENT_MODE="${AGENT_MODE:-paper}"
  export API_JWT="${API_JWT:-}"
  python /app/skills/execution/server.py &
  EXECUTION_PID=$!
  echo "Execution pipeline started (PID: ${EXECUTION_PID})"
fi

# ─── Start Hermes Agent ───────────────────────────────────────────────────────
if command -v hermes &> /dev/null; then
  exec hermes start \
      --config /app/hermes.yaml \
      --skills-dir /app/skills \
      2>&1 | tee /app/logs/agent-stdout.log
else
  echo "hermes CLI not found, running in standalone mode"
  # Keep container alive for the execution skill
  tail -f /dev/null
fi