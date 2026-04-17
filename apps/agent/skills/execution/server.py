"""
SRPNT — Execution Pipeline MCP Tool Server

This is the ONLY tool the agent calls to place trades.
It enforces risk checks BEFORE any order is built or signed.

Pipeline:
  1. Risk check (local enforcement)
  2. Order construction (paper or live)
  3. Signing (agent keypair in live mode, mock in paper mode)
  4. Submission (SRPNT API in live, simulation in paper)
  5. Recording (POST to SRPNT API)
  6. Notification (Telegram)

Persistence:
  Portfolio state and trade history are stored in SQLite at /app/data/execution.db.
  On restart, the agent restores its portfolio state and can continue trading.
"""

import os
import json
import time
import uuid
import sqlite3
import httpx
import asyncio
from dataclasses import dataclass, field, asdict
from typing import Optional
from mcp.server import Server
from mcp.types import Tool, TextContent
from mcp.server.stdio import stdio_server


# ─── Config ───────────────────────────────────────────────────────────────────

SRPNT_API_URL = os.environ.get("SRPNT_API_URL", "http://localhost:4000")
AGENT_ID = os.environ.get("AGENT_ID", "")
AGENT_MODE = os.environ.get("AGENT_MODE", "paper")
PAPER_SLIPPAGE_BPS = float(os.environ.get("PAPER_SLIPPAGE_BPS", "2"))
API_JWT = os.environ.get("API_JWT", "")

MAX_POSITION_PCT = float(os.environ.get("RISK_MAX_POSITION_PCT", "10"))
MAX_LEVERAGE = int(os.environ.get("RISK_MAX_LEVERAGE", "20"))
DAILY_DRAWDOWN_PCT = float(os.environ.get("RISK_DAILY_DRAWDOWN_PCT", "15"))
MAX_OPEN_POSITIONS = int(os.environ.get("RISK_MAX_OPEN_POSITIONS", "5"))
MAX_ORDER_SIZE_USD = float(os.environ.get("RISK_MAX_ORDER_SIZE_USD", "10000"))
COOLDOWN_AFTER_LOSS_MIN = int(os.environ.get("RISK_COOLDOWN_MIN", "15"))
ALLOWED_MARKETS = [m.strip() for m in os.environ.get("ALLOWED_MARKETS", "SOL-PERP,BTC-PERP,ETH-PERP").split(",")]

SOLANA_RPC_URL = os.environ.get("SOLANA_RPC_URL", "https://api.mainnet-beta.solana.com")

DB_PATH = os.environ.get("EXECUTION_DB_PATH", "/app/data/execution.db")


# ─── SQLite Persistence ────────────────────────────────────────────────────────

def _ensure_db():
    os.makedirs(os.path.dirname(DB_PATH), exist_ok=True)
    conn = sqlite3.connect(DB_PATH)
    conn.executescript("""
        CREATE TABLE IF NOT EXISTS portfolio_state (
            key TEXT PRIMARY KEY,
            value TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS open_positions (
            market TEXT PRIMARY KEY,
            side TEXT NOT NULL,
            size_usd REAL NOT NULL,
            leverage INTEGER NOT NULL,
            entry_price REAL NOT NULL,
            margin_used REAL NOT NULL,
            opened_at REAL NOT NULL
        );
        CREATE TABLE IF NOT EXISTS trade_history (
            id TEXT PRIMARY KEY,
            market TEXT NOT NULL,
            side TEXT NOT NULL,
            size_usd REAL NOT NULL,
            leverage INTEGER NOT NULL,
            entry_price REAL NOT NULL,
            exit_price REAL,
            pnl REAL,
            fees REAL DEFAULT 0,
            mode TEXT NOT NULL,
            status TEXT NOT NULL,
            reasoning TEXT,
            created_at REAL NOT NULL
        );
    """)
    conn.commit()
    conn.close()


def _load_state(key: str, default: str = "") -> str:
    conn = sqlite3.connect(DB_PATH)
    row = conn.execute("SELECT value FROM portfolio_state WHERE key = ?", (key,)).fetchone()
    conn.close()
    return row[0] if row else default


def _save_state(key: str, value: str):
    conn = sqlite3.connect(DB_PATH)
    conn.execute("INSERT OR REPLACE INTO portfolio_state (key, value) VALUES (?, ?)", (key, value))
    conn.commit()
    conn.close()


def _load_positions() -> list[dict]:
    conn = sqlite3.connect(DB_PATH)
    rows = conn.execute("SELECT market, side, size_usd, leverage, entry_price, margin_used, opened_at FROM open_positions").fetchall()
    conn.close()
    return [
        {"market": r[0], "side": r[1], "size_usd": r[2], "leverage": r[3], "entry_price": r[4], "margin_used": r[5], "opened_at": r[6]}
        for r in rows
    ]


def _save_position(pos: dict):
    conn = sqlite3.connect(DB_PATH)
    conn.execute(
        "INSERT OR REPLACE INTO open_positions (market, side, size_usd, leverage, entry_price, margin_used, opened_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
        (pos["market"], pos["side"], pos["size_usd"], pos["leverage"], pos["entry_price"], pos["margin_used"], pos.get("opened_at", time.time()))
    )
    conn.commit()
    conn.close()


def _remove_position(market: str):
    conn = sqlite3.connect(DB_PATH)
    conn.execute("DELETE FROM open_positions WHERE market = ?", (market,))
    conn.commit()
    conn.close()


def _save_trade(trade: dict):
    conn = sqlite3.connect(DB_PATH)
    conn.execute(
        "INSERT OR REPLACE INTO trade_history (id, market, side, size_usd, leverage, entry_price, exit_price, pnl, fees, mode, status, reasoning, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
        (
            trade.get("order_id", trade.get("id", uuid.uuid4().hex[:12])),
            trade.get("market"), trade.get("side"), trade.get("size_usd"),
            trade.get("leverage"), trade.get("entry_price"), trade.get("exit_price"),
            trade.get("pnl"), trade.get("fees", 0), trade.get("mode", AGENT_MODE),
            trade.get("status", "FILLED"), trade.get("reasoning"), trade.get("created_at", time.time())
        )
    )
    conn.commit()
    conn.close()


def _load_recent_trades(limit: int = 50) -> list[dict]:
    conn = sqlite3.connect(DB_PATH)
    rows = conn.execute("SELECT id, market, side, size_usd, leverage, entry_price, exit_price, pnl, fees, mode, status, reasoning, created_at FROM trade_history ORDER BY created_at DESC LIMIT ?", (limit,)).fetchall()
    conn.close()
    return [
        {"id": r[0], "market": r[1], "side": r[2], "size_usd": r[3], "leverage": r[4],
         "entry_price": r[5], "exit_price": r[6], "pnl": r[7], "fees": r[8],
         "mode": r[9], "status": r[10], "reasoning": r[11], "created_at": r[12]}
        for r in rows
    ]


_ensure_db()


# ─── Portfolio State (persisted) ──────────────────────────────────────────────

portfolio_state = {
    "total_value_usd": float(_load_state("total_value_usd", "10000.0")),
    "daily_pnl": float(_load_state("daily_pnl", "0.0")),
    "last_order_time": float(_load_state("last_order_time", "0.0")),
    "consecutive_rejections": int(_load_state("consecutive_rejections", "0")),
    "circuit_breaker_active": _load_state("circuit_breaker_active", "false") == "true",
    "open_positions": _load_positions(),
}


def _persist_portfolio():
    _save_state("total_value_usd", str(portfolio_state["total_value_usd"]))
    _save_state("daily_pnl", str(portfolio_state["daily_pnl"]))
    _save_state("last_order_time", str(portfolio_state["last_order_time"]))
    _save_state("consecutive_rejections", str(portfolio_state["consecutive_rejections"]))
    _save_state("circuit_breaker_active", "true" if portfolio_state["circuit_breaker_active"] else "false")


# ─── Risk Engine ──────────────────────────────────────────────────────────────

@dataclass
class RiskCheckResult:
    allowed: bool
    reason: str = ""
    details: dict = field(default_factory=dict)


def check_risk(market: str, side: str, size_usd: float, leverage: int) -> RiskCheckResult:
    if portfolio_state["circuit_breaker_active"]:
        return RiskCheckResult(allowed=False, reason="Circuit breaker active", details={"circuit_breaker": True})

    if market not in ALLOWED_MARKETS:
        return RiskCheckResult(allowed=False, reason=f"Market {market} not allowed", details={"allowed": ALLOWED_MARKETS})

    if leverage > MAX_LEVERAGE:
        return RiskCheckResult(allowed=False, reason=f"Leverage {leverage}x exceeds max {MAX_LEVERAGE}x", details={"max_leverage": MAX_LEVERAGE})

    if size_usd > MAX_ORDER_SIZE_USD:
        return RiskCheckResult(allowed=False, reason=f"Order ${size_usd} exceeds max ${MAX_ORDER_SIZE_USD}", details={"max_order_size": MAX_ORDER_SIZE_USD})

    portfolio_value = portfolio_state["total_value_usd"]
    max_position_usd = portfolio_value * (MAX_POSITION_PCT / 100)
    if size_usd > max_position_usd:
        return RiskCheckResult(
            allowed=False,
            reason=f"Position ${size_usd} exceeds {MAX_POSITION_PCT}% of portfolio (${max_position_usd:.0f})",
            details={"max_position_pct": MAX_POSITION_PCT, "portfolio_value": portfolio_value},
        )

    open_count = len(portfolio_state["open_positions"])
    if open_count >= MAX_OPEN_POSITIONS:
        return RiskCheckResult(allowed=False, reason=f"Max {MAX_OPEN_POSITIONS} open positions reached", details={"open_positions": open_count})

    daily_pnl = portfolio_state["daily_pnl"]
    max_drawdown_usd = portfolio_value * (DAILY_DRAWDOWN_PCT / 100)
    if daily_pnl < 0 and abs(daily_pnl) >= max_drawdown_usd * 0.8:
        return RiskCheckResult(
            allowed=False,
            reason=f"Daily drawdown {abs(daily_pnl)/portfolio_value*100:.1f}% approaching limit {DAILY_DRAWDOWN_PCT}%",
            details={"daily_pnl": daily_pnl, "daily_drawdown_pct": DAILY_DRAWDOWN_PCT},
        )

    if portfolio_state["last_order_time"] > 0:
        elapsed_min = (time.time() - portfolio_state["last_order_time"]) / 60
        if elapsed_min < COOLDOWN_AFTER_LOSS_MIN and portfolio_state["daily_pnl"] < 0:
            remaining = COOLDOWN_AFTER_LOSS_MIN - elapsed_min
            return RiskCheckResult(allowed=False, reason=f"Cooldown active, {remaining:.0f} min remaining", details={"cooldown_remaining_min": remaining})

    return RiskCheckResult(allowed=True)


# ─── Paper Trading Engine ────────────────────────────────────────────────────

async def get_oracle_price(market: str) -> float:
    symbol_map = {"SOL-PERP": "SOL", "ETH-PERP": "ETH", "BTC-PERP": "BTC"}
    base = symbol_map.get(market, market.split("-")[0])

    try:
        async with httpx.AsyncClient(timeout=10.0) as client:
            resp = await client.get(f"https://api.jup.ag/price/v2?ids={base}-USDC")
            data = resp.json()
            if base in data.get("data", {}):
                return float(data["data"][base]["price"])
    except Exception:
        pass

    fallbacks = {"SOL-PERP": 180.0, "ETH-PERP": 3200.0, "BTC-PERP": 95000.0}
    return fallbacks.get(market, 100.0)


async def simulate_paper_trade(market: str, side: str, size_usd: float, leverage: int) -> dict:
    entry_price = await get_oracle_price(market)
    slippage = entry_price * (PAPER_SLIPPAGE_BPS / 10000)
    if side.upper() == "LONG":
        fill_price = entry_price + slippage
    else:
        fill_price = entry_price - slippage

    margin_used = size_usd / leverage
    notional = size_usd

    return {
        "status": "FILLED",
        "mode": "paper",
        "market": market,
        "side": side.upper(),
        "size_usd": size_usd,
        "leverage": leverage,
        "entry_price": round(entry_price, 4),
        "fill_price": round(fill_price, 4),
        "margin_used": round(margin_used, 2),
        "notional": round(notional, 2),
        "slippage_bps": PAPER_SLIPPAGE_BPS,
        "fees": round(notional * 0.0006, 4),
        "order_id": f"paper_{uuid.uuid4().hex[:8]}",
        "timestamp": time.time(),
    }


# ─── Live Trading Engine ──────────────────────────────────────────────────────

async def submit_live_trade(market: str, side: str, size_usd: float, leverage: int) -> dict:
    if not AGENT_ID or not API_JWT:
        return {
            "status": "ERROR",
            "reason": "Agent not configured for live trading (missing AGENT_ID or API_JWT)",
            "market": market,
            "side": side.upper(),
        }

    try:
        async with httpx.AsyncClient(timeout=30.0) as client:
            resp = await client.post(
                f"{SRPNT_API_URL}/perps/place-order",
                json={
                    "agentId": AGENT_ID,
                    "market": market,
                    "side": side.upper(),
                    "sizeUsd": size_usd,
                    "leverage": leverage,
                    "orderType": "MARKET",
                },
                headers={"Authorization": f"Bearer {API_JWT}"},
            )
            data = resp.json()

            if resp.status_code < 300 and data.get("status") == "SUBMITTED":
                return {
                    "status": "SUBMITTED",
                    "mode": "live",
                    "market": market,
                    "side": side.upper(),
                    "size_usd": size_usd,
                    "leverage": leverage,
                    "tx_signature": data.get("txSignature"),
                    "trade_id": data.get("tradeId"),
                    "order_id": data.get("tradeId", uuid.uuid4().hex[:8]),
                    "timestamp": time.time(),
                }

            return {
                "status": "ERROR",
                "reason": data.get("error", data.get("message", "Unknown API error")),
                "market": market,
                "side": side.upper(),
            }
    except Exception as e:
        return {
            "status": "ERROR",
            "reason": f"API request failed: {str(e)}",
            "market": market,
            "side": side.upper(),
        }


# ─── Recording ────────────────────────────────────────────────────────────────

async def record_trade_to_api(trade_result: dict) -> bool:
    if not AGENT_ID or not API_JWT:
        return True

    try:
        async with httpx.AsyncClient(timeout=10.0) as client:
            resp = await client.post(
                f"{SRPNT_API_URL}/agents/{AGENT_ID}/trades",
                json={
                    "market": trade_result.get("market"),
                    "side": trade_result.get("side", "").lower(),
                    "order_type": "market",
                    "size_usd": trade_result.get("size_usd"),
                    "leverage": trade_result.get("leverage"),
                    "entry_price": trade_result.get("fill_price") or trade_result.get("entry_price"),
                    "fees": trade_result.get("fees", 0),
                    "status": trade_result.get("status", "FILLED").lower(),
                    "mode": trade_result.get("mode", "paper").lower(),
                },
                headers={"Authorization": f"Bearer {API_JWT}"},
            )
            return resp.status_code < 300
    except Exception:
        return False


async def notify_telegram(trade_result: dict) -> None:
    bot_token = os.environ.get("TG_BOT_TOKEN")
    chat_id = os.environ.get("TG_USER_ID")
    if not bot_token or not chat_id:
        return

    market = trade_result.get("market", "?")
    side = trade_result.get("side", "?")
    size = trade_result.get("size_usd", 0)
    entry = trade_result.get("fill_price") or trade_result.get("entry_price", 0)

    text = f"📋 Trade Executed\n{side} {market}\nSize: ${size:.0f}\nEntry: {entry}\nMode: {trade_result.get('mode', '?')}"

    try:
        async with httpx.AsyncClient(timeout=5.0) as client:
            await client.post(
                f"https://api.telegram.org/bot{bot_token}/sendMessage",
                json={"chat_id": chat_id, "text": text, "parse_mode": "HTML"},
            )
    except Exception:
        pass


# ─── MCP Server ──────────────────────────────────────────────────────────────

server = Server("srpnt-execution")


@server.list_tools()
async def list_tools() -> list[Tool]:
    return [
        Tool(
            name="execute_order",
            description="Execute a trade order through the full pipeline: risk check → order build → sign → submit. This is the ONLY way to place trades. Risk guardrails are enforced at the middleware level.",
            inputSchema={
                "type": "object",
                "properties": {
                    "market": {"type": "string", "description": "Market symbol, e.g. SOL-PERP"},
                    "side": {"type": "string", "enum": ["long", "LONG", "short", "SHORT"], "description": "Trade direction"},
                    "size_usd": {"type": "number", "description": "Position size in USD"},
                    "leverage": {"type": "integer", "description": "Leverage multiplier (1-100)"},
                    "reasoning": {"type": "string", "description": "Why you are making this trade. Stored in trade history for future context."},
                },
                "required": ["market", "side", "size_usd", "leverage"],
            },
        ),
        Tool(
            name="close_position",
            description="Close an existing position. Risk checks are bypassed for position closes.",
            inputSchema={
                "type": "object",
                "properties": {
                    "market": {"type": "string", "description": "Market symbol to close, e.g. SOL-PERP"},
                    "reasoning": {"type": "string", "description": "Why you are closing this position."},
                },
                "required": ["market"],
            },
        ),
        Tool(
            name="get_portfolio_status",
            description="Get current portfolio status including open positions, PnL, and risk utilization.",
            inputSchema={"type": "object", "properties": {}},
        ),
        Tool(
            name="get_trade_history",
            description="Get recent trade history with reasoning. Use this to recall past decisions and maintain consistency.",
            inputSchema={
                "type": "object",
                "properties": {
                    "limit": {"type": "integer", "description": "Number of recent trades to return", "default": 20},
                },
            },
        ),
    ]


@server.call_tool()
async def call_tool(name: str, arguments: dict) -> list[TextContent]:
    if name == "execute_order":
        market = arguments.get("market", "")
        side = arguments.get("side", "").upper()
        size_usd = float(arguments.get("size_usd", 0))
        leverage = int(arguments.get("leverage", 1))
        reasoning = arguments.get("reasoning", "")

        risk_result = check_risk(market, side, size_usd, leverage)
        if not risk_result.allowed:
            portfolio_state["consecutive_rejections"] += 1
            if portfolio_state["consecutive_rejections"] >= 3:
                portfolio_state["circuit_breaker_active"] = True
            _persist_portfolio()
            return [TextContent(type="text", text=json.dumps({
                "status": "REJECTED",
                "reason": risk_result.reason,
                "details": risk_result.details,
                "pipeline_step": "risk_check",
            }, indent=2))]

        portfolio_state["consecutive_rejections"] = 0

        if AGENT_MODE == "paper":
            trade_result = await simulate_paper_trade(market, side, size_usd, leverage)
        else:
            trade_result = await submit_live_trade(market, side, size_usd, leverage)

        if trade_result.get("status") in ("FILLED", "SUBMITTED"):
            portfolio_state["last_order_time"] = time.time()
            position = {
                "market": market,
                "side": side,
                "size_usd": size_usd,
                "leverage": leverage,
                "entry_price": trade_result.get("fill_price") or trade_result.get("entry_price"),
                "margin_used": trade_result.get("margin_used", 0),
                "opened_at": time.time(),
            }
            portfolio_state["open_positions"].append(position)
            _save_position(position)

            trade_result["reasoning"] = reasoning
            _save_trade(trade_result)

        _persist_portfolio()

        await record_trade_to_api(trade_result)
        await notify_telegram(trade_result)

        return [TextContent(type="text", text=json.dumps(trade_result, indent=2))]

    elif name == "close_position":
        market = arguments.get("market", "")
        reasoning = arguments.get("reasoning", "")

        position = next(
            (p for p in portfolio_state["open_positions"] if p["market"] == market),
            None,
        )
        if not position:
            return [TextContent(type="text", text=json.dumps({
                "status": "ERROR",
                "reason": f"No open position for {market}",
            }, indent=2))]

        exit_price = await get_oracle_price(market)
        entry_price = position["entry_price"]
        side = position["side"]
        size_usd = position["size_usd"]
        leverage = position["leverage"]

        if side == "LONG":
            pnl = (exit_price - entry_price) / entry_price * size_usd
        else:
            pnl = (entry_price - exit_price) / entry_price * size_usd

        portfolio_state["open_positions"] = [
            p for p in portfolio_state["open_positions"] if p["market"] != market
        ]
        _remove_position(market)

        if pnl < 0:
            portfolio_state["daily_pnl"] += pnl

        close_result = {
            "status": "CLOSED",
            "mode": AGENT_MODE,
            "market": market,
            "side": side,
            "size_usd": size_usd,
            "leverage": leverage,
            "entry_price": entry_price,
            "exit_price": exit_price,
            "pnl": round(pnl, 2),
            "reasoning": reasoning,
            "order_id": f"close_{uuid.uuid4().hex[:8]}",
            "timestamp": time.time(),
            "created_at": time.time(),
        }

        _save_trade(close_result)
        _persist_portfolio()

        await record_trade_to_api(close_result)
        await notify_telegram(close_result)

        return [TextContent(type="text", text=json.dumps(close_result, indent=2))]

    elif name == "get_portfolio_status":
        total_value = portfolio_state["total_value_usd"]
        open_positions = len(portfolio_state["open_positions"])
        daily_pnl = portfolio_state["daily_pnl"]
        daily_pnl_pct = (daily_pnl / total_value * 100) if total_value > 0 else 0

        return [TextContent(type="text", text=json.dumps({
            "total_value_usd": total_value,
            "daily_pnl": daily_pnl,
            "daily_pnl_pct": round(daily_pnl_pct, 2),
            "open_positions": open_positions,
            "positions": portfolio_state["open_positions"],
            "mode": AGENT_MODE,
            "circuit_breaker": portfolio_state["circuit_breaker_active"],
            "risk_limits": {
                "max_position_pct": MAX_POSITION_PCT,
                "max_leverage": MAX_LEVERAGE,
                "daily_drawdown_pct": DAILY_DRAWDOWN_PCT,
                "max_open_positions": MAX_OPEN_POSITIONS,
                "max_order_size_usd": MAX_ORDER_SIZE_USD,
                "cooldown_after_loss_min": COOLDOWN_AFTER_LOSS_MIN,
                "allowed_markets": ALLOWED_MARKETS,
            },
            "consecutive_rejections": portfolio_state["consecutive_rejections"],
        }, indent=2))]

    elif name == "get_trade_history":
        limit = int(arguments.get("limit", 20))
        trades = _load_recent_trades(limit)
        return [TextContent(type="text", text=json.dumps({
            "trades": trades,
            "count": len(trades),
        }, indent=2))]

    return [TextContent(type="text", text=json.dumps({"error": f"Unknown tool: {name}"}))]


async def main():
    async with stdio_server() as (read_stream, write_stream):
        await server.run(read_stream, write_stream, server.create_initialization_options())


if __name__ == "__main__":
    asyncio.run(main())
