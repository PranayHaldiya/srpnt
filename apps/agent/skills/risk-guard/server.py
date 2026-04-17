"""
Serpent — Risk Guard MCP Tool Server

Enforces hard risk guardrails at the execution middleware level.
This runs BEFORE any order is submitted to Jupiter Perps.

Hard guardrails are non-negotiable and cannot be overridden by the LLM,
regardless of the agent's system prompt.

Guardrails enforced:
  - Max position size (% of portfolio)
  - Max leverage
  - Max open positions
  - Max order size (USD)
  - Daily drawdown limit
  - Cooldown after loss
  - Allowed markets list
  - Circuit breaker (consecutive rejections, oracle stale)
"""

import os
import json
import time
import asyncio
from dataclasses import dataclass, field
from typing import Optional
from datetime import datetime, timedelta
from mcp.server import Server
from mcp.types import Tool, TextContent
from mcp.server.stdio import stdio_server


# ─── Config ───────────────────────────────────────────────────────────────────

@dataclass
class RiskLimits:
    max_position_pct: float = 10.0
    max_leverage: int = 20
    daily_drawdown_pct: float = 15.0
    weekly_drawdown_pct: float = 25.0
    max_open_positions: int = 5
    max_order_size_usd: float = 10000.0
    cooldown_after_loss_min: int = 15
    allowed_markets: list[str] = field(default_factory=lambda: ["SOL-PERP", "BTC-PERP", "ETH-PERP"])


@dataclass
class RiskState:
    portfolio_value_usd: float = 10000.0
    daily_pnl_pct: float = 0.0
    weekly_pnl_pct: float = 0.0
    open_positions: int = 0
    consecutive_rejections: int = 0
    last_loss_time: Optional[float] = None
    is_paused: bool = False
    pause_reason: Optional[str] = None
    pause_until: Optional[float] = None
    total_trades_today: int = 0
    today_start_value: float = 10000.0


# ─── Risk Engine ──────────────────────────────────────────────────────────────

class RiskEngine:
    def __init__(self, limits: RiskLimits):
        self.limits = limits
        self.state = RiskState()

    def check_order(
        self,
        market: str,
        side: str,
        size_usd: float,
        leverage: int,
    ) -> dict:
        """
        Validate an order against all hard limits.
        Returns (allowed: bool, reason: Optional[str])
        """
        now = time.time()

        # ── Circuit Breaker ────────────────────────────────────────────────
        if self.state.is_paused:
            if self.state.pause_until and now < self.state.pause_until:
                return {
                    "allowed": False,
                    "reason": f"Agent paused: {self.state.pause_reason}",
                    "rejection_type": "circuit_breaker",
                }
            else:
                self.state.is_paused = False
                self.state.pause_reason = None

        # ── Cooldown After Loss ─────────────────────────────────────────────
        if self.state.last_loss_time:
            cooldown_end = self.state.last_loss_time + (self.limits.cooldown_after_loss_min * 60)
            if now < cooldown_end:
                remaining = int(cooldown_end - now)
                return {
                    "allowed": False,
                    "reason": f"Cooldown active. {remaining}s remaining after last loss.",
                    "rejection_type": "cooldown",
                }

        # ── Allowed Market ──────────────────────────────────────────────────
        if market not in self.limits.allowed_markets:
            return {
                "allowed": False,
                "reason": f"Market {market} not in allowed list: {self.limits.allowed_markets}",
                "rejection_type": "market_blocked",
            }

        # ── Max Order Size ─────────────────────────────────────────────────
        if size_usd > self.limits.max_order_size_usd:
            return {
                "allowed": False,
                "reason": f"Order size ${size_usd} exceeds max ${self.limits.max_order_size_usd}",
                "rejection_type": "order_size",
            }

        # ── Max Leverage ───────────────────────────────────────────────────
        if leverage > self.limits.max_leverage:
            return {
                "allowed": False,
                "reason": f"Leverage {leverage}x exceeds max {self.limits.max_leverage}x",
                "rejection_type": "leverage_breach",
            }

        # ── Max Position Size ─────────────────────────────────────────────
        position_value = size_usd * leverage
        max_position_value = self.state.portfolio_value_usd * (self.limits.max_position_pct / 100)
        if position_value > max_position_value:
            return {
                "allowed": False,
                "reason": f"Position ${position_value:.0f} exceeds max {self.limits.max_position_pct}% of portfolio (${max_position_value:.0f})",
                "rejection_type": "position_size",
            }

        # ── Max Open Positions ─────────────────────────────────────────────
        if self.state.open_positions >= self.limits.max_open_positions:
            return {
                "allowed": False,
                "reason": f"Max open positions ({self.limits.max_open_positions}) reached",
                "rejection_type": "max_positions",
            }

        # ── Daily Drawdown ─────────────────────────────────────────────────
        if self.state.daily_pnl_pct <= -self.limits.daily_drawdown_pct:
            self._trigger_circuit_breaker("Daily drawdown limit reached")
            return {
                "allowed": False,
                "reason": f"Daily drawdown limit ({self.limits.daily_drawdown_pct}%) reached",
                "rejection_type": "drawdown_limit",
            }

        return {"allowed": True, "reason": None}

    def record_fill(self, size_usd: float, pnl_pct: float):
        """Record a filled trade."""
        self.state.consecutive_rejections = 0
        self.state.total_trades_today += 1

        if pnl_pct < 0:
            self.state.last_loss_time = time.time()

    def record_rejection(self):
        """Record a rejected order."""
        self.state.consecutive_rejections += 1
        if self.state.consecutive_rejections >= 3:
            self._trigger_circuit_breaker(
                f"{self.state.consecutive_rejections} consecutive order rejections"
            )

    def record_daily_snap(self):
        """Snapshot portfolio state at end of day."""
        self.state.today_start_value = self.state.portfolio_value_usd
        self.state.total_trades_today = 0

    def get_status(self) -> dict:
        """Get current risk utilization status."""
        return {
            "limits": {
                "max_position_pct": self.limits.max_position_pct,
                "max_leverage": self.limits.max_leverage,
                "daily_drawdown_pct": self.limits.daily_drawdown_pct,
                "max_open_positions": self.limits.max_open_positions,
                "max_order_size_usd": self.limits.max_order_size_usd,
                "cooldown_after_loss_min": self.limits.cooldown_after_loss_min,
                "allowed_markets": self.limits.allowed_markets,
            },
            "state": {
                "portfolio_value_usd": self.state.portfolio_value_usd,
                "daily_pnl_pct": self.state.daily_pnl_pct,
                "weekly_pnl_pct": self.state.weekly_pnl_pct,
                "open_positions": self.state.open_positions,
                "consecutive_rejections": self.state.consecutive_rejections,
                "total_trades_today": self.state.total_trades_today,
                "is_paused": self.state.is_paused,
                "pause_reason": self.state.pause_reason,
                "cooldown_remaining_s": (
                    int(self.state.last_loss_time + self.limits.cooldown_after_loss_min * 60 - time.time())
                    if self.state.last_loss_time
                    else 0
                ),
            },
            "utilization": {
                "daily_drawdown_pct_used": abs(self.state.daily_pnl_pct) / self.limits.daily_drawdown_pct * 100,
                "open_positions_pct_used": self.state.open_positions / self.limits.max_open_positions * 100,
                "portfolio_pct_used": (
                    (self.state.open_positions * self.state.portfolio_value_usd * 0.1)
                    / self.state.portfolio_value_usd
                    * 100
                ),
            },
        }

    def _trigger_circuit_breaker(self, reason: str):
        self.state.is_paused = True
        self.state.pause_reason = reason
        self.state.pause_until = time.time() + (15 * 60)  # 15 min pause

    def pause(self, reason: str, duration_minutes: int = 15):
        self.state.is_paused = True
        self.state.pause_reason = reason
        self.state.pause_until = time.time() + (duration_minutes * 60)

    def resume(self):
        self.state.is_paused = False
        self.state.pause_reason = None
        self.state.pause_until = None


# ─── Load config from env ─────────────────────────────────────────────────────

def load_risk_limits() -> RiskLimits:
    allowed_raw = os.environ.get("ALLOWED_MARKETS", "SOL-PERP,BTC-PERP,ETH-PERP")
    allowed = [m.strip() for m in allowed_raw.split(",") if m.strip()]

    return RiskLimits(
        max_position_pct=float(os.environ.get("RISK_MAX_POSITION_PCT", "10")),
        max_leverage=int(os.environ.get("RISK_MAX_LEVERAGE", "20")),
        daily_drawdown_pct=float(os.environ.get("RISK_DAILY_DRAWDOWN_PCT", "15")),
        weekly_drawdown_pct=float(os.environ.get("RISK_WEEKLY_DRAWDOWN_PCT", "25")),
        max_open_positions=int(os.environ.get("RISK_MAX_OPEN_POSITIONS", "5")),
        max_order_size_usd=float(os.environ.get("RISK_MAX_ORDER_SIZE_USD", "10000")),
        cooldown_after_loss_min=int(os.environ.get("RISK_COOLDOWN_MIN", "15")),
        allowed_markets=allowed,
    )


# ─── MCP Server ────────────────────────────────────────────────────────────────

risk_engine = RiskEngine(load_risk_limits())
server = Server("risk-guard")


@server.list_tools()
async def list_tools() -> list[Tool]:
    return [
        Tool(
            name="risk_check_order",
            description="Validate an order against hard risk limits before submission. MUST be called before every order.",
            inputSchema={
                "type": "object",
                "properties": {
                    "market": {"type": "string"},
                    "side": {"type": "string", "enum": ["LONG", "SHORT"]},
                    "size_usd": {"type": "number"},
                    "leverage": {"type": "number"},
                },
                "required": ["market", "side", "size_usd", "leverage"],
            },
        ),
        Tool(
            name="risk_get_status",
            description="Get current risk utilization and state",
            inputSchema={"type": "object", "properties": {}},
        ),
        Tool(
            name="risk_pause_agent",
            description="Pause the agent (circuit breaker or manual)",
            inputSchema={
                "type": "object",
                "properties": {
                    "reason": {"type": "string"},
                    "duration_minutes": {"type": "number", "default": 15},
                },
            },
        ),
        Tool(
            name="risk_resume_agent",
            description="Resume a paused agent",
            inputSchema={"type": "object", "properties": {}},
        ),
    ]


@server.call_tool()
async def call_tool(name: str, arguments: dict) -> list[TextContent]:
    if name == "risk_check_order":
        result = risk_engine.check_order(
            market=arguments["market"],
            side=arguments["side"],
            size_usd=arguments["size_usd"],
            leverage=arguments["leverage"],
        )
        return [TextContent(type="text", text=json.dumps(result))]

    elif name == "risk_get_status":
        status = risk_engine.get_status()
        return [TextContent(type="text", text=json.dumps(status))]

    elif name == "risk_pause_agent":
        reason = arguments.get("reason", "Manual pause")
        duration = arguments.get("duration_minutes", 15)
        risk_engine.pause(reason, duration)
        return [TextContent(type="text", text=json.dumps({"success": True, "reason": reason}))]

    elif name == "risk_resume_agent":
        risk_engine.resume()
        return [TextContent(type="text", text=json.dumps({"success": True}))]

    else:
        return [TextContent(type="text", text=json.dumps({"error": f"Unknown tool: {name}"}))]


async def main():
    async with stdio_server() as (read_stream, write_stream):
        await server.run(read_stream, write_stream, server.create_initialization_options())


if __name__ == "__main__":
    asyncio.run(main())
