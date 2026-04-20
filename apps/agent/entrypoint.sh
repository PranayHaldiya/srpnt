#!/bin/bash
set -euo pipefail

# Force Python to flush stdout immediately for Docker logs
export PYTHONUNBUFFERED=1

echo "═══════════════════════════════════════════"
echo "  SRPNT Agent Runtime"
echo "  Agent ID: ${AGENT_ID:-unknown}"
echo "  Mode:     ${AGENT_MODE:-paper}"
echo "  LLM:      ${LLM_PROVIDER:-unknown}/${LLM_MODEL:-unknown}"
echo "═══════════════════════════════════════════"

# ─── Create directories ────────────────────────────────────────────────────────
mkdir -p /app/data /app/logs /app/config

# ─── Validate required env vars ───────────────────────────────────────────────
missing=0
for var in AGENT_ID LLM_API_KEY LLM_PROVIDER LLM_MODEL; do
  if [[ -z "${!var:-}" ]]; then
    echo "ERROR: $var is required but not set"
    missing=1
  fi
done
if [[ $missing -eq 1 ]]; then
  echo "Exiting due to missing required environment variables."
  exit 1
fi

# ─── Write Hermes config ─────────────────────────────────────────────────────
python /app/write_config.py

# ─── Set provider-specific API key env var for Hermes ─────────────────────────
case "${LLM_PROVIDER}" in
  openai)   export OPENAI_API_KEY="${LLM_API_KEY}" ;;
  anthropic) export ANTHROPIC_API_KEY="${LLM_API_KEY}" ;;
  openrouter) export OPENROUTER_API_KEY="${LLM_API_KEY}" ;;
  deepseek) export DEEPSEEK_API_KEY="${LLM_API_KEY}" ;;
  *)        export OPENAI_API_KEY="${LLM_API_KEY}" ;;
esac

# ─── Start the agent ──────────────────────────────────────────────────────────
exec python /app/srpnt_runner.py
