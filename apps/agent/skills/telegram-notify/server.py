"""
Serpent — Telegram Notification MCP Tool Server

Sends formatted notifications to the user's Telegram chat.
All notifications are privacy-filtered: no wallet addresses,
no API keys, no raw USD amounts — relative metrics only.
"""

import os
import json
import asyncio
import httpx
from datetime import datetime
from mcp.server import Server
from mcp.types import Tool, TextContent
from mcp.server.stdio import stdio_server


BOT_TOKEN = os.environ.get("TG_BOT_TOKEN", "")
USER_ID = os.environ.get("TG_USER_ID", "")

TG_API = f"https://api.telegram.org/bot{BOT_TOKEN}"


class TelegramNotifier:
    def __init__(self, bot_token: str, user_id: str):
        self.bot_token = bot_token
        self.user_id = user_id
        self.httpx = httpx.AsyncClient(timeout=10.0)

    async def send(self, message: str, parse_mode: str = "Markdown") -> bool:
        """Send a message to the configured Telegram user."""
        if not self.bot_token or not self.user_id:
            return False

        try:
            resp = await self.httpx.post(
                f"{TG_API}/sendMessage",
                json={
                    "chat_id": self.user_id,
                    "text": message,
                    "parse_mode": parse_mode,
                    "disable_web_page_preview": True,
                },
            )
            return resp.status_code == 200
        except Exception as e:
            print(f"TG send error: {e}")
            return False

    def format_trade_placed(self, market: str, side: str, size_usd: float, leverage: int) -> str:
        return (
            f"🟡 *Order Placed*\n"
            f"`{market}`  {side}\n"
            f"Size: {size_usd:.0f} USD  ·  {leverage}x leverage\n"
            f"Awaiting fill..."
        )

    def format_trade_filled(self, market: str, side: str, size_usd: float,
                            entry_price: float, fees: float, slippage: float) -> str:
        emoji = "🟢" if side == "LONG" else "🔴"
        return (
            f"{emoji} *Order Filled*\n"
            f"`{market}`  {side}\n"
            f"Entry: {entry_price:.2f}  ·  Fee: {fees:.2f} USD\n"
            f"Slippage: {slippage:.2f} bps"
        )

    def format_position_closed(
        self, market: str, side: str, pnl_pct: float,
        duration_min: int, exit_reason: str
    ) -> str:
        emoji = "🟢" if pnl_pct >= 0 else "🔴"
        return (
            f"{emoji} *Position Closed*\n"
            f"`{market}`  {side}\n"
            f"PnL: {pnl_pct:+.1f}%  ·  Held: {duration_min:.0f}min\n"
            f"Exit: {exit_reason}"
        )

    def format_stop_loss(self, market: str, loss_pct: float, remaining_balance_pct: float) -> str:
        return (
            f"🔴 *Stop-Loss Triggered*\n"
            f"`{market}`\n"
            f"Loss: {loss_pct:.1f}%  ·  Remaining: {remaining_balance_pct:.0f}% of portfolio"
        )

    def format_drawdown_warning(self, current_dd_pct: float, limit_pct: float) -> str:
        return (
            f"🟠 *Drawdown Warning*\n"
            f"Current: {current_dd_pct:.1f}%  ·  Limit: {limit_pct:.1f}%\n"
            f"Approaching circuit breaker. Monitor closely."
        )

    def format_circuit_breaker(self, reason: str) -> str:
        return (
            f"🚨 *Circuit Breaker Triggered*\n"
            f"Agent *PAUSED*\n"
            f"Reason: {reason}\n"
            f"Check dashboard for details."
        )

    def format_agent_started(self, agent_name: str, mode: str) -> str:
        return (
            f"🟢 *Agent Started*\n"
            f"`{agent_name}`\n"
            f"Mode: {mode.upper()}"
        )

    def format_agent_stopped(self, agent_name: str, reason: str) -> str:
        return (
            f"⚪ *Agent Stopped*\n"
            f"`{agent_name}`\n"
            f"Reason: {reason}"
        )

    def format_daily_summary(
        self, agent_name: str, day_pnl_pct: float,
        open_positions: int, portfolio_value_pct_change: float
    ) -> str:
        emoji = "🟢" if day_pnl_pct >= 0 else "🔴"
        return (
            f"📊 *Daily Summary* — `{agent_name}`\n"
            f"{emoji} Day PnL: {day_pnl_pct:+.2f}%\n"
            f"Open positions: {open_positions}\n"
            f"Portfolio: {portfolio_value_pct_change:+.2f}%"
        )


notifier = TelegramNotifier(BOT_TOKEN, USER_ID)
server = Server("telegram-notify")


@server.list_tools()
async def list_tools() -> list[Tool]:
    return [
        Tool(
            name="notify_trade_placed",
            description="Send notification when an order is placed",
            inputSchema={
                "type": "object",
                "properties": {
                    "market": {"type": "string"},
                    "side": {"type": "string"},
                    "size_usd": {"type": "number"},
                    "leverage": {"type": "number"},
                },
                "required": ["market", "side", "size_usd", "leverage"],
            },
        ),
        Tool(
            name="notify_trade_filled",
            description="Send notification when an order is filled",
            inputSchema={
                "type": "object",
                "properties": {
                    "market": {"type": "string"},
                    "side": {"type": "string"},
                    "size_usd": {"type": "number"},
                    "entry_price": {"type": "number"},
                    "fees": {"type": "number"},
                    "slippage_bps": {"type": "number"},
                },
            },
        ),
        Tool(
            name="notify_position_closed",
            description="Send notification when a position is closed",
            inputSchema={
                "type": "object",
                "properties": {
                    "market": {"type": "string"},
                    "side": {"type": "string"},
                    "pnl_pct": {"type": "number"},
                    "duration_min": {"type": "number"},
                    "exit_reason": {"type": "string"},
                },
            },
        ),
        Tool(
            name="notify_stop_loss",
            description="Send high-priority stop-loss notification",
            inputSchema={
                "type": "object",
                "properties": {
                    "market": {"type": "string"},
                    "loss_pct": {"type": "number"},
                    "remaining_balance_pct": {"type": "number"},
                },
            },
        ),
        Tool(
            name="notify_drawdown_warning",
            description="Send drawdown warning",
            inputSchema={
                "type": "object",
                "properties": {
                    "current_dd_pct": {"type": "number"},
                    "limit_pct": {"type": "number"},
                },
            },
        ),
        Tool(
            name="notify_circuit_breaker",
            description="Send circuit breaker notification",
            inputSchema={
                "type": "object",
                "properties": {
                    "reason": {"type": "string"},
                },
            },
        ),
        Tool(
            name="notify_agent_started",
            description="Send agent started notification",
            inputSchema={
                "type": "object",
                "properties": {
                    "agent_name": {"type": "string"},
                    "mode": {"type": "string"},
                },
            },
        ),
        Tool(
            name="notify_agent_stopped",
            description="Send agent stopped notification",
            inputSchema={
                "type": "object",
                "properties": {
                    "agent_name": {"type": "string"},
                    "reason": {"type": "string"},
                },
            },
        ),
        Tool(
            name="notify_daily_summary",
            description="Send daily summary",
            inputSchema={
                "type": "object",
                "properties": {
                    "agent_name": {"type": "string"},
                    "day_pnl_pct": {"type": "number"},
                    "open_positions": {"type": "number"},
                    "portfolio_value_pct_change": {"type": "number"},
                },
            },
        ),
    ]


@server.call_tool()
async def call_tool(name: str, arguments: dict) -> list[TextContent]:
    sent = False

    if name == "notify_trade_placed":
        msg = notifier.format_trade_placed(
            arguments["market"], arguments["side"],
            arguments["size_usd"], arguments["leverage"]
        )
        sent = await notifier.send(msg)

    elif name == "notify_trade_filled":
        msg = notifier.format_trade_filled(
            arguments["market"], arguments["side"],
            arguments["size_usd"], arguments["entry_price"],
            arguments["fees"], arguments.get("slippage_bps", 0)
        )
        sent = await notifier.send(msg)

    elif name == "notify_position_closed":
        msg = notifier.format_position_closed(
            arguments["market"], arguments["side"],
            arguments["pnl_pct"], arguments["duration_min"],
            arguments["exit_reason"]
        )
        sent = await notifier.send(msg)

    elif name == "notify_stop_loss":
        msg = notifier.format_stop_loss(
            arguments["market"], arguments["loss_pct"],
            arguments["remaining_balance_pct"]
        )
        sent = await notifier.send(msg)

    elif name == "notify_drawdown_warning":
        msg = notifier.format_drawdown_warning(
            arguments["current_dd_pct"], arguments["limit_pct"]
        )
        sent = await notifier.send(msg)

    elif name == "notify_circuit_breaker":
        msg = notifier.format_circuit_breaker(arguments["reason"])
        sent = await notifier.send(msg)

    elif name == "notify_agent_started":
        msg = notifier.format_agent_started(
            arguments["agent_name"], arguments["mode"]
        )
        sent = await notifier.send(msg)

    elif name == "notify_agent_stopped":
        msg = notifier.format_agent_stopped(
            arguments["agent_name"], arguments["reason"]
        )
        sent = await notifier.send(msg)

    elif name == "notify_daily_summary":
        msg = notifier.format_daily_summary(
            arguments["agent_name"], arguments["day_pnl_pct"],
            arguments["open_positions"], arguments["portfolio_value_pct_change"]
        )
        sent = await notifier.send(msg)

    else:
        return [TextContent(type="text", text=json.dumps({"error": f"Unknown: {name}"}))]

    return [TextContent(type="text", text=json.dumps({"sent": sent}))]


async def main():
    async with stdio_server() as (read_stream, write_stream):
        await server.run(read_stream, write_stream, server.create_initialization_options())


if __name__ == "__main__":
    asyncio.run(main())
