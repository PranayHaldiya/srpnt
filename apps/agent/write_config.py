"""
Generate Hermes config and MCP server configs from environment variables.
Called by entrypoint.sh before the agent starts.
"""

import os
import json

AGENT_ID = os.environ.get("AGENT_ID", "")
AGENT_MODE = os.environ.get("AGENT_MODE", "paper")
LLM_PROVIDER = os.environ.get("LLM_PROVIDER", "openai")
LLM_MODEL = os.environ.get("LLM_MODEL", "gpt-4o")
LLM_API_KEY = os.environ.get("LLM_API_KEY", "")
LLM_BASE_URL = os.environ.get("LLM_BASE_URL", "")
SYSTEM_PROMPT = os.environ.get("SYSTEM_PROMPT", "You are an autonomous trading agent.")
PERSONA_NAME = os.environ.get("PERSONA_NAME", "Custom")

# Risk params
RISK = {
    "max_position_pct": os.environ.get("RISK_MAX_POSITION_PCT", "10"),
    "max_leverage": os.environ.get("RISK_MAX_LEVERAGE", "20"),
    "daily_drawdown_pct": os.environ.get("RISK_DAILY_DRAWDOWN_PCT", "15"),
    "weekly_drawdown_pct": os.environ.get("RISK_WEEKLY_DRAWDOWN_PCT", "25"),
    "max_open_positions": os.environ.get("RISK_MAX_OPEN_POSITIONS", "5"),
    "max_order_size_usd": os.environ.get("RISK_MAX_ORDER_SIZE_USD", "10000"),
    "cooldown_min": os.environ.get("RISK_COOLDOWN_MIN", "15"),
    "allowed_markets": os.environ.get("ALLOWED_MARKETS", "SOL-PERP,BTC-PERP,ETH-PERP"),
}

# Build the full system prompt with hard guardrails appended
markets_list = RISK["allowed_markets"]
full_prompt = f"""[Persona: {PERSONA_NAME}]

{SYSTEM_PROMPT}

[HARD GUARDRAILS — execution-enforced, non-overridable]
- max_position_pct: {RISK['max_position_pct']}% of portfolio
- max_leverage: {RISK['max_leverage']}x
- daily_drawdown_limit: {RISK['daily_drawdown_pct']}%
- max_open_positions: {RISK['max_open_positions']}
- max_order_size_usd: ${RISK['max_order_size_usd']}
- cooldown_after_loss_min: {RISK['cooldown_min']}
- allowed_markets: [{markets_list}]
- forbidden_actions: [withdrawal, transfer, account_modify]

You MUST use the execute_order tool for ALL trades. Never try to submit transactions directly.
Use get_portfolio_status to check your current positions before trading.
Use get_trade_history to recall past decisions and maintain consistency.
"""

# Write the config as a JSON file the agent runner reads
config = {
    "agent_id": AGENT_ID,
    "mode": AGENT_MODE,
    "llm": {
        "provider": LLM_PROVIDER,
        "model": LLM_MODEL,
        "api_key": LLM_API_KEY,
        "base_url": LLM_BASE_URL,
    },
    "system_prompt": full_prompt,
    "risk": RISK,
}

os.makedirs("/app/config", exist_ok=True)
with open("/app/config/agent.json", "w") as f:
    json.dump(config, f, indent=2)

print(f"[config] Written /app/config/agent.json for agent {AGENT_ID}")
print(f"[config] Mode: {AGENT_MODE}, LLM: {LLM_PROVIDER}/{LLM_MODEL}")
print(f"[config] Markets: {markets_list}")

# ─── Write Hermes config (~/.hermes/config.yaml) ─────────────────────────────
# This tells Hermes about our custom MCP tool servers so the agent can trade.

import yaml  # noqa: E402

hermes_dir = os.path.expanduser("~/.hermes")
os.makedirs(hermes_dir, exist_ok=True)
for subdir in ["cron", "sessions", "logs", "memories", "skills", "pairing", "hooks"]:
    os.makedirs(os.path.join(hermes_dir, subdir), exist_ok=True)

hermes_config = {
    "model": {
        "provider": LLM_PROVIDER,
        "model": LLM_MODEL,
    },
    "mcp_servers": {
        "execution": {
            "command": "python",
            "args": ["/app/skills/execution/server.py"],
            "tools": {
                "include": [
                    "execute_order",
                    "close_position",
                    "get_portfolio_status",
                    "get_trade_history",
                ],
            },
        },
        "jupiter-perps": {
            "command": "python",
            "args": ["/app/skills/jupiter-perps/server.py"],
            "tools": {
                "include": [
                    "jupiter_get_market_info",
                    "jupiter_get_account_info",
                    "jupiter_get_funding_rates",
                    "jupiter_get_positions",
                ],
            },
        },
        "risk-guard": {
            "command": "python",
            "args": ["/app/skills/risk-guard/server.py"],
            "tools": {
                "include": [
                    "risk_check_order",
                    "risk_get_status",
                ],
            },
        },
    },
}

hermes_config_path = os.path.join(hermes_dir, "config.yaml")
try:
    with open(hermes_config_path, "w") as f:
        yaml.dump(hermes_config, f, default_flow_style=False)
    print(f"[config] Written {hermes_config_path} with MCP servers")
except Exception as e:
    # yaml might not be installed, write as JSON fallback
    print(f"[config] yaml not available ({e}), writing config.yaml as JSON")
    with open(hermes_config_path, "w") as f:
        json.dump(hermes_config, f, indent=2)

# Write the .env file for Hermes (API keys)
hermes_env_path = os.path.join(hermes_dir, ".env")
env_lines = []
if LLM_PROVIDER == "openai":
    env_lines.append(f"OPENAI_API_KEY={LLM_API_KEY}")
elif LLM_PROVIDER == "anthropic":
    env_lines.append(f"ANTHROPIC_API_KEY={LLM_API_KEY}")
elif LLM_PROVIDER == "openrouter":
    env_lines.append(f"OPENROUTER_API_KEY={LLM_API_KEY}")
elif LLM_PROVIDER == "deepseek":
    env_lines.append(f"DEEPSEEK_API_KEY={LLM_API_KEY}")
else:
    env_lines.append(f"OPENAI_API_KEY={LLM_API_KEY}")

with open(hermes_env_path, "w") as f:
    f.write("\n".join(env_lines) + "\n")

print(f"[config] Written {hermes_env_path}")
