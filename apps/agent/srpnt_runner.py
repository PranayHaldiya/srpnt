"""
SRPNT Agent Runner

Starts the agent using Hermes as a Python library with MCP tool servers.
Falls back to a standalone execution loop if Hermes is not available.

Architecture:
  1. Start MCP skill servers as subprocesses (execution, jupiter-perps, risk-guard, telegram)
  2. Start a health HTTP endpoint on port 8642
  3. Launch Hermes AIAgent with the MCP servers configured
  4. If Hermes unavailable, run a simple polling loop using the execution skill directly
"""

import os
import sys
import json
import time
import signal
import asyncio
import subprocess
import threading
from pathlib import Path

# ─── Health server (runs in background thread) ───────────────────────────────

def start_health_server(port: int = 8642):
    """Minimal HTTP health endpoint so Docker healthcheck works."""
    from http.server import HTTPServer, BaseHTTPRequestHandler

    agent_id = os.environ.get("AGENT_ID", "unknown")
    mode = os.environ.get("AGENT_MODE", "paper")

    class Handler(BaseHTTPRequestHandler):
        def do_GET(self):
            if self.path == "/health":
                body = json.dumps({
                    "status": "ok",
                    "agent_id": agent_id,
                    "mode": mode,
                    "timestamp": time.time(),
                }).encode()
                self.send_response(200)
                self.send_header("Content-Type", "application/json")
                self.end_headers()
                self.wfile.write(body)
            else:
                self.send_response(404)
                self.end_headers()

        def log_message(self, format, *args):
            pass  # suppress access logs

    server = HTTPServer(("0.0.0.0", port), Handler)
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    print(f"[health] Listening on http://0.0.0.0:{port}/health")
    return server


# ─── MCP Skill Server Management ─────────────────────────────────────────────

SKILL_SERVERS = []

def start_skill_server(name: str, script: str) -> subprocess.Popen | None:
    """Start an MCP skill server as a subprocess."""
    path = Path(script)
    if not path.exists():
        print(f"[skills] {name}: {script} not found, skipping")
        return None

    proc = subprocess.Popen(
        [sys.executable, str(path)],
        stdin=subprocess.PIPE,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        env=os.environ.copy(),
    )
    SKILL_SERVERS.append((name, proc))
    print(f"[skills] {name} started (PID {proc.pid})")
    return proc


def stop_all_skills():
    """Gracefully stop all skill server subprocesses."""
    for name, proc in SKILL_SERVERS:
        if proc.poll() is None:
            proc.terminate()
            try:
                proc.wait(timeout=5)
            except subprocess.TimeoutExpired:
                proc.kill()
            print(f"[skills] {name} stopped")


# ─── Hermes Agent (library mode) ─────────────────────────────────────────────

def run_with_hermes(config: dict):
    """Run the agent using Hermes AIAgent as a Python library."""
    try:
        from run_agent import AIAgent
    except ImportError:
        print("[hermes] Hermes not installed, falling back to standalone mode")
        return False

    llm = config["llm"]
    provider = llm["provider"]
    model = llm["model"]
    base_url = llm.get("base_url", "") or None

    # Hermes doesn't have "openai" in its provider registry — it uses OpenRouter
    # as its default routing layer. To use providers directly, we must pass both
    # api_key AND base_url for OpenAI-compatible providers.
    # Anthropic is special — it has a native provider in Hermes's registry.
    PROVIDER_BASE_URLS = {
        "openai": "https://api.openai.com/v1",
        "deepseek": "https://api.deepseek.com/v1",
        "openrouter": "https://openrouter.ai/api/v1",
    }

    api_key = llm.get("api_key", "") or os.environ.get("LLM_API_KEY", "")
    custom_base_url = llm.get("base_url", "")

    kwargs: dict = {
        "model": model,
        "ephemeral_system_prompt": config["system_prompt"],
        "quiet_mode": True,
        "skip_context_files": True,
        "skip_memory": True,
        "max_iterations": 50,
        "disabled_toolsets": ["terminal", "browser", "file_read", "file_write", "file_edit"],
    }

    if provider == "anthropic":
        # Anthropic has a native provider in Hermes — use provider param, not base_url.
        # Hermes reads ANTHROPIC_API_KEY from env (set by entrypoint.sh).
        kwargs["provider"] = "anthropic"
        print(f"[hermes] Starting AIAgent with provider=anthropic (native), model={model}")
    elif custom_base_url:
        # Custom endpoint — user provided their own base_url
        kwargs["api_key"] = api_key
        kwargs["base_url"] = custom_base_url
        print(f"[hermes] Starting AIAgent with custom base_url={custom_base_url[:40]}..., model={model}")
    elif provider in PROVIDER_BASE_URLS:
        # Known OpenAI-compatible provider — pass api_key + base_url
        kwargs["api_key"] = api_key
        kwargs["base_url"] = PROVIDER_BASE_URLS[provider]
        print(f"[hermes] Starting AIAgent with base_url={PROVIDER_BASE_URLS[provider]}, model={model}")
    else:
        # Unknown provider — try as custom with OpenAI base URL as fallback
        kwargs["api_key"] = api_key
        kwargs["base_url"] = "https://api.openai.com/v1"
        print(f"[hermes] Starting AIAgent with fallback base_url, model={model}")

    try:
        agent = AIAgent(**kwargs)
    except Exception as e:
        print(f"[hermes] Failed to create AIAgent: {e}")
        import traceback
        traceback.print_exc()
        return False

    # Initial prompt to get the agent thinking about markets
    mode = config.get("mode", "paper")
    markets = config.get("risk", {}).get("allowed_markets", "SOL-PERP,BTC-PERP,ETH-PERP")

    initial_prompt = (
        f"You are now active in {mode.upper()} mode. "
        f"Your allowed markets are: {markets}. "
        f"Start by checking your portfolio status using get_portfolio_status, "
        f"then analyze the current market conditions for your allowed markets. "
        f"Make trading decisions based on your strategy."
    )

    print(f"[hermes] Sending initial prompt...")
    try:
        response = agent.chat(initial_prompt)
        print(f"[hermes] Agent initial response: {response[:500]}...")
    except Exception as e:
        print(f"[hermes] Initial prompt error: {e}")
        import traceback
        traceback.print_exc()
        # Don't return False — still enter the loop

    # Continuous loop — agent checks markets periodically
    interval = int(os.environ.get("AGENT_LOOP_INTERVAL", "300"))  # 5 min default
    print(f"[hermes] Entering trading loop (interval={interval}s)")

    while True:
        time.sleep(interval)
        try:
            loop_prompt = (
                "Check your portfolio status and current market conditions. "
                "If you see a trading opportunity that fits your strategy and risk limits, execute it. "
                "If not, explain why you're waiting."
            )
            response = agent.chat(loop_prompt)
            print(f"[hermes] [{time.strftime('%H:%M:%S')}] {response[:150]}...")
        except KeyboardInterrupt:
            break
        except Exception as e:
            print(f"[hermes] Loop error: {e}")
            time.sleep(30)

    return True


# ─── Standalone Mode (no Hermes) ─────────────────────────────────────────────

def run_standalone(config: dict):
    """
    Fallback: run without Hermes. The execution skill server runs as a
    standalone process, and we keep the container alive for the health endpoint.
    The agent won't autonomously trade in this mode — it just stays alive
    and responds to health checks.
    """
    print("[standalone] Hermes not available. Agent is alive but not trading autonomously.")
    print("[standalone] The execution MCP skill is running and can be called externally.")
    print("[standalone] To enable autonomous trading, install Hermes Agent.")

    # Notify API that we're in degraded mode
    api_url = os.environ.get("SRPNT_API_URL", "")
    agent_id = os.environ.get("AGENT_ID", "")
    jwt = os.environ.get("API_JWT", "")

    if api_url and agent_id and jwt:
        try:
            import httpx
            httpx.post(
                f"{api_url}/agents/{agent_id}/logs",
                json={"level": "WARN", "message": "Agent running in standalone mode (Hermes not available)"},
                headers={"Authorization": f"Bearer {jwt}"},
                timeout=5.0,
            )
        except Exception:
            pass

    # Keep alive
    try:
        while True:
            time.sleep(60)
    except KeyboardInterrupt:
        pass


# ─── Main ─────────────────────────────────────────────────────────────────────

def main():
    # Load config
    config_path = "/app/config/agent.json"
    if not os.path.exists(config_path):
        print(f"[agent] Config not found at {config_path}")
        sys.exit(1)

    with open(config_path) as f:
        config = json.load(f)

    print(f"[agent] Agent {config['agent_id']} starting in {config['mode']} mode")

    # Start health server
    start_health_server(port=int(os.environ.get("AGENT_PORT", "8642")))

    # Register signal handlers for graceful shutdown
    def shutdown(sig, frame):
        print(f"\n[agent] Received signal {sig}, shutting down...")
        stop_all_skills()
        sys.exit(0)

    signal.signal(signal.SIGTERM, shutdown)
    signal.signal(signal.SIGINT, shutdown)

    # Start MCP skill servers
    start_skill_server("execution", "/app/skills/execution/server.py")
    start_skill_server("jupiter-perps", "/app/skills/jupiter-perps/server.py")
    start_skill_server("risk-guard", "/app/skills/risk-guard/server.py")
    start_skill_server("telegram-notify", "/app/skills/telegram-notify/server.py")

    # Try Hermes first, fall back to standalone
    if not run_with_hermes(config):
        run_standalone(config)

    stop_all_skills()


if __name__ == "__main__":
    main()
