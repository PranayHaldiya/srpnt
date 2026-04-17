"use client";

import { useWallet } from "@solana/wallet-adapter-react";
import { useWalletModal } from "@solana/wallet-adapter-react-ui";
import { useEffect, useState, useCallback } from "react";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/lib/auth";

function shortenAddress(address: string): string {
  return `${address.slice(0, 4)}...${address.slice(-4)}`;
}

export function WalletButton() {
  const { publicKey, connected } = useWallet();
  const { setVisible } = useWalletModal();
  const { isAuthenticated, isAuthenticating, solanaPubkey, signOut, hasPrivy, privyLogin } = useAuth();
  const [mounted, setMounted] = useState(false);
  const [showMenu, setShowMenu] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  const handleConnect = useCallback(() => {
    setVisible(true);
  }, [setVisible]);

  const handleSocialLogin = useCallback(() => {
    if (privyLogin) privyLogin();
  }, [privyLogin]);

  if (!mounted) {
    return <div className="h-7 w-24 rounded-md bg-muted animate-pulse" />;
  }

  if (isAuthenticating) {
    return (
      <div className="h-7 px-3 rounded-md border border-border text-sm text-muted-foreground animate-pulse flex items-center">
        Authenticating...
      </div>
    );
  }

  if (connected && publicKey && isAuthenticated) {
    const display = solanaPubkey
      ? shortenAddress(solanaPubkey)
      : shortenAddress(publicKey.toBase58());

    return (
      <div className="relative">
        <button
          onClick={() => setShowMenu(!showMenu)}
          className="inline-flex items-center gap-1.5 h-7 px-3 rounded-md border border-border text-sm font-mono text-foreground transition-colors duration-150 hover:bg-accent"
        >
          <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
          {display}
          <svg className="h-3 w-3 text-muted-foreground" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" />
          </svg>
        </button>
        {showMenu && (
          <>
            <div className="fixed inset-0 z-40" onClick={() => setShowMenu(false)} />
            <div className="absolute right-0 top-full mt-1 z-50 min-w-[160px] rounded-md border border-border bg-card p-1 shadow-lg">
              <button
                onClick={() => {
                  setShowMenu(false);
                  signOut();
                }}
                className="w-full flex items-center justify-start rounded px-2 py-1.5 text-sm text-muted-foreground hover:text-foreground hover:bg-accent transition-colors"
              >
                Disconnect
              </button>
            </div>
          </>
        )}
      </div>
    );
  }

  if (connected && publicKey && !isAuthenticated) {
    return (
      <div className="h-7 px-3 rounded-md border border-yellow-500/50 text-sm text-yellow-500 flex items-center animate-pulse">
        Signing...
      </div>
    );
  }

  return (
    <div className="flex items-center gap-2">
      <Button
        onClick={handleConnect}
        size="sm"
        className="h-7 px-3 text-sm"
      >
        Connect Wallet
      </Button>
      {hasPrivy && privyLogin && (
        <Button
          onClick={handleSocialLogin}
          size="sm"
          variant="outline"
          className="h-7 px-3 text-sm"
        >
          Social Login
        </Button>
      )}
    </div>
  );
}