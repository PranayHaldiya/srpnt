"use client";

import {
  ConnectionProvider,
  WalletProvider,
} from "@solana/wallet-adapter-react";
import { WalletModalProvider } from "@solana/wallet-adapter-react-ui";
import {
  PhantomWalletAdapter,
  SolflareWalletAdapter,
} from "@solana/wallet-adapter-wallets";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useMemo, useState, lazy, Suspense } from "react";

import "@solana/wallet-adapter-react-ui/styles.css";

const RPC_URL =
  process.env.NEXT_PUBLIC_SOLANA_RPC_URL ||
  process.env.NEXT_PUBLIC_HELIUS_RPC_URL ||
  "https://api.mainnet-beta.solana.com";

const PRIVY_APP_ID = process.env.NEXT_PUBLIC_PRIVY_APP_ID;
const PRIVY_ENABLED = !!PRIVY_APP_ID && PRIVY_APP_ID !== "demo";

function SolanaProvider({ children }: { children: React.ReactNode }) {
  const endpoint = useMemo(() => RPC_URL, []);
  const wallets = useMemo(
    () => [new PhantomWalletAdapter(), new SolflareWalletAdapter()],
    [],
  );

  return (
    <ConnectionProvider endpoint={endpoint}>
      <WalletProvider wallets={wallets} autoConnect>
        <WalletModalProvider>{children}</WalletModalProvider>
      </WalletProvider>
    </ConnectionProvider>
  );
}

function QueryProvider({ children }: { children: React.ReactNode }) {
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            staleTime: 30 * 1000,
            retry: 1,
          },
        },
      }),
  );

  return (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
}

// Lazy-load Privy only when actually configured to avoid
// "useWallets called outside PrivyProvider" warnings in dev.
const LazyPrivyWrapper = lazy(async () => {
  const { PrivyProvider } = await import("@privy-io/react-auth");
  return {
    default: ({ children }: { children: React.ReactNode }) => (
      <PrivyProvider
        appId={PRIVY_APP_ID!}
        config={{
          embeddedWallets: { createOnLogin: "users-without-wallets" },
          loginMethods: ["wallet", "email", "google", "twitter", "discord"],
          appearance: { theme: "dark", accentColor: "#ffffff" },
        }}
      >
        {children}
      </PrivyProvider>
    ),
  };
});

function OptionalPrivyProvider({ children }: { children: React.ReactNode }) {
  if (!PRIVY_ENABLED) return <>{children}</>;

  return (
    <Suspense fallback={<>{children}</>}>
      <LazyPrivyWrapper>{children}</LazyPrivyWrapper>
    </Suspense>
  );
}

export function Providers({ children }: { children: React.ReactNode }) {
  return (
    <OptionalPrivyProvider>
      <SolanaProvider>
        <QueryProvider>{children}</QueryProvider>
      </SolanaProvider>
    </OptionalPrivyProvider>
  );
}
