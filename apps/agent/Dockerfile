# SRPNT Agent Runtime
# Powered by Hermes Agent Framework (https://github.com/NousResearch/hermes-agent)
FROM python:3.11-slim

LABEL org.opencontainers.image.title="SRPNT Agent"
LABEL org.opencontainers.image.description="Agentic perps trading runtime on Solana"

# ─── System deps ──────────────────────────────────────────────────────────────
RUN apt-get update && apt-get install -y --no-install-recommends \
    curl git build-essential pkg-config libssl-dev \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

# ─── Python deps (cached layer) ──────────────────────────────────────────────
COPY pyproject.toml ./
RUN pip install --no-cache-dir -e ".[all]" 2>/dev/null || \
    pip install --no-cache-dir \
      "hermes-agent[mcp] @ git+https://github.com/NousResearch/hermes-agent.git" \
      httpx pydantic python-dotenv toml mcp pyyaml

# ─── App code ─────────────────────────────────────────────────────────────────
COPY . .

# ─── Directories + fix Windows line endings ───────────────────────────────────
RUN mkdir -p /app/data /app/logs /app/config \
    && find /app -name "*.sh" -exec sed -i 's/\r$//' {} + \
    && find /app -name "*.py" -exec sed -i 's/\r$//' {} + \
    && chmod +x entrypoint.sh

EXPOSE 8642

ENTRYPOINT ["/app/entrypoint.sh"]
