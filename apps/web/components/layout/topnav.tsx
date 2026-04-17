"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/components/ui/button";
import { useAuth } from "@/lib/auth";
import { WalletButton } from "./wallet-button";

const NAV = [
  { label: "Dashboard", href: "/" },
  { label: "Agents", href: "/agents" },
  { label: "Settings", href: "/settings" },
];

export function TopNav() {
  const pathname = usePathname();
  const { isAuthenticated } = useAuth();

  return (
    <nav className="sticky top-0 z-40 border-b border-border bg-background/80 backdrop-blur-sm">
      <div className="mx-auto flex h-12 max-w-5xl items-center justify-between px-6">
        <div className="flex items-center gap-6">
          <Link href="/" className="font-mono text-sm font-semibold tracking-tight text-foreground">
            SRPNT
          </Link>
          <div className="flex items-center gap-1">
            {NAV.map((item) => {
              const isActive =
                item.href === "/"
                  ? pathname === "/"
                  : pathname.startsWith(item.href);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={cn(
                    "px-3 py-1.5 rounded-md text-sm transition-colors duration-150",
                    isActive
                      ? "text-foreground font-medium"
                      : "text-muted-foreground hover:text-foreground"
                  )}
                >
                  {item.label}
                </Link>
              );
            })}
          </div>
        </div>
        <div className="flex items-center gap-2">
          {isAuthenticated && (
            <Link
              href="/agents/new"
              className="hidden sm:inline-flex items-center justify-center h-7 px-3 rounded-md bg-foreground text-background text-sm font-medium transition-colors duration-150 hover:bg-foreground/90"
            >
              New Agent
            </Link>
          )}
          <WalletButton />
        </div>
      </div>
    </nav>
  );
}