"use client";

import * as React from "react";
import { cn } from "./button";

interface ProgressBarProps {
  value: number;
  max?: number;
  label?: string;
  showValue?: boolean;
  className?: string;
  color?: "primary" | "success" | "warning" | "destructive";
}

const bars: Record<string, string> = {
  primary: "bg-foreground",
  success: "bg-success",
  warning: "bg-yellow-500",
  destructive: "bg-destructive",
};

export function ProgressBar({
  value,
  max = 100,
  label,
  showValue = true,
  className,
  color = "primary",
}: ProgressBarProps) {
  const pct = Math.min((value / max) * 100, 100);

  return (
    <div className={cn("space-y-1", className)}>
      {(label || showValue) && (
        <div className="flex items-center justify-between text-xs">
          {label && <span className="text-muted-foreground">{label}</span>}
          {showValue && <span className="font-mono tabular-nums text-foreground">{pct.toFixed(0)}%</span>}
        </div>
      )}
      <div className="h-1 w-full overflow-hidden rounded-full bg-secondary">
        <div className={cn("h-full rounded-full transition-all duration-300", bars[color])} style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}