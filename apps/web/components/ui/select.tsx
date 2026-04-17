"use client";

import * as React from "react";
import { cn } from "./button";
import { ChevronDown } from "lucide-react";

export interface SelectProps {
  value: string;
  onChange: (value: string) => void;
  options: { value: string; label: string; description?: string }[];
  label?: string;
  placeholder?: string;
  className?: string;
}

export function Select({ value, onChange, options, label, placeholder = "Select...", className }: SelectProps) {
  const [open, setOpen] = React.useState(false);
  const ref = React.useRef<HTMLDivElement>(null);

  React.useEffect(() => {
    function handleClick(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    }
    document.addEventListener("mousedown", handleClick);
    return () => document.removeEventListener("mousedown", handleClick);
  }, []);

  const selected = options.find((o) => o.value === value);

  return (
    <div className={cn("space-y-1", className)} ref={ref}>
      {label && <label className="text-xs text-muted-foreground">{label}</label>}
      <div className="relative">
        <button
          type="button"
          onClick={() => setOpen(!open)}
          className={cn(
            "flex h-9 w-full items-center justify-between rounded-md border border-border bg-background px-3 py-2 text-sm",
            "hover:border-foreground/20 focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2 focus:ring-offset-background",
            open && "ring-2 ring-ring/30"
          )}
        >
          <span className={cn(selected ? "text-foreground" : "text-muted-foreground")}>{selected ? selected.label : placeholder}</span>
          <ChevronDown className={cn("h-4 w-4 text-muted-foreground transition-transform duration-150", open && "rotate-180")} />
        </button>
        {open && (
          <div className="absolute z-50 mt-1 w-full rounded-md border border-border bg-popover shadow-md">
            <div className="max-h-60 overflow-auto p-1">
              {options.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => { onChange(opt.value); setOpen(false); }}
                  className={cn("flex w-full flex-col items-start rounded-md px-3 py-2 text-left text-sm hover:bg-accent", opt.value === value && "bg-accent")}
                >
                  <span className="text-foreground">{opt.label}</span>
                  {opt.description && <span className="text-xs text-muted-foreground mt-0.5">{opt.description}</span>}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}