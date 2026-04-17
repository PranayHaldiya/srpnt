"use client";

import { useMemo } from "react";
import {
  AreaChart,
  Area,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
} from "recharts";

interface PerformanceChartProps {
  data: Array<{ date: string; value: number; pnl: number }>;
  height?: number;
}

export function PerformanceChart({ data, height = 200 }: PerformanceChartProps) {
  const chartData = useMemo(() => {
    if (!data || data.length === 0) {
      // Generate 7-day mock data for empty state
      const now = Date.now();
      return Array.from({ length: 7 }, (_, i) => ({
        date: new Date(now - (6 - i) * 24 * 60 * 60 * 1000)
          .toISOString()
          .split("T")[0],
        value: 10000 + (Math.random() - 0.4) * 200,
        pnl: (Math.random() - 0.4) * 50,
      }));
    }
    return data.map((d) => ({
      date: d.date.split("T")[0] ?? d.date,
      value: d.value,
      pnl: d.pnl,
    }));
  }, [data]);

  const isPositive = chartData.length > 1 && chartData[chartData.length - 1].value >= chartData[0].value;

  return (
    <ResponsiveContainer width="100%" height={height}>
      <AreaChart data={chartData} margin={{ top: 5, right: 5, bottom: 5, left: 5 }}>
        <defs>
          <linearGradient id="pnlGradient" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={isPositive ? "#22c55e" : "#ef4444"} stopOpacity={0.3} />
            <stop offset="100%" stopColor={isPositive ? "#22c55e" : "#ef4444"} stopOpacity={0} />
          </linearGradient>
        </defs>
        <XAxis
          dataKey="date"
          tick={{ fontSize: 10, fill: "hsl(0 0% 63.9%)" }}
          tickLine={false}
          axisLine={false}
          tickFormatter={(v: string) => v.slice(5)}
        />
        <YAxis
          tick={{ fontSize: 10, fill: "hsl(0 0% 63.9%)" }}
          tickLine={false}
          axisLine={false}
          width={50}
          tickFormatter={(v: number) => `$${(v / 1000).toFixed(1)}k`}
        />
        <Tooltip
          contentStyle={{
            backgroundColor: "hsl(0 0% 6%)",
            border: "1px solid hsl(0 0% 14.9%)",
            borderRadius: "6px",
            fontSize: "12px",
          }}
          labelStyle={{ color: "hsl(0 0% 98%)" }}
          itemStyle={{ color: isPositive ? "#22c55e" : "#ef4444" }}
          formatter={(value: number) => [`$${value.toFixed(2)}`, "Value"]}
        />
        <Area
          type="monotone"
          dataKey="value"
          stroke={isPositive ? "#22c55e" : "#ef4444"}
          strokeWidth={1.5}
          fill="url(#pnlGradient)"
        />
      </AreaChart>
    </ResponsiveContainer>
  );
}