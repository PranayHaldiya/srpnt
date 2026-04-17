# SRPNT Agent Runtime
# Powered by Hermes Agent Framework
FROM python:3.11-slim

LABEL org.opencontainers.image.title="SRPNT Agent"
LABEL org.opencontainers.image.description="Agentic perps trading runtime on Solana"
LABEL org.opencontainers.image.source="https://github.com/srpnt/srpnt"

# ─── System deps ──────────────────────────────────────────────────────────────
RUN apt-get update && apt-get install -y --no-install-recommends \
    curl \
    git \
    build-essential \
    pkg-config \
    libssl-dev \
    && rm -rf /var/lib/apt/lists/*

# ─── UV package manager ──────────────────────────────────────────────────────
RUN curl -LsSf https://astral.sh/uv/install.sh | sh
ENV PATH="/root/.local/bin:$PATH"

# ─── Working directory ───────────────────────────────────────────────────────
WORKDIR /app

# ─── Python deps ──────────────────────────────────────────────────────────────
COPY pyproject.toml ./
RUN uv venv && uv pip install --no-cache -r pyproject.toml || true

# ─── Hermes Agent ─────────────────────────────────────────────────────────────
RUN uv tool install hermes-agent@0.9.0 || echo "hermes-agent not on PyPI, will use local install"

# ─── App code ─────────────────────────────────────────────────────────────────
COPY . .

# ─── Install skills into venv ─────────────────────────────────────────────────
RUN pip install --no-cache-dir -e /app/skills/execution 2>/dev/null || true

# ─── Entry point ──────────────────────────────────────────────────────────────
RUN chmod +x entrypoint.sh
ENTRYPOINT ["/app/entrypoint.sh"]
CMD ["python", "-m", "mcp.server.stdio", "--help"]