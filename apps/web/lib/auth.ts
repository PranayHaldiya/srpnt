"use client";

import { useWallet } from "@solana/wallet-adapter-react";
import { usePrivy, useWallets } from "@privy-io/react-auth";
import { useCallback, useEffect, useRef, useState } from "react";
import { authApi, type VerifyResponse } from "@/lib/api";

interface AuthState {
  userId: string | null;
  solanaPubkey: string | null;
  displayName: string | null;
  isAuthenticated: boolean;
  isLoading: boolean;
}

export function useAuth() {
  const { publicKey, connected, signMessage, disconnect: walletDisconnect } = useWallet();

  // Privy hooks — safe to call even without PrivyProvider (returns defaults)
  let privyReady = false;
  let privyAuthenticated = false;
  let privyLogin: (() => void) | null = null;
  let privyLogout: (() => void) | null = null;
  let privyUser: any = null;
  let privyWallets: any[] = [];
  try {
    const privy = usePrivy();
    const pWallets = useWallets();
    privyReady = privy.ready;
    privyAuthenticated = privy.authenticated;
    privyLogin = privy.login;
    privyLogout = privy.logout;
    privyUser = privy.user;
    privyWallets = pWallets.wallets;
  } catch {
    // Privy not configured — that's fine
  }

  const [authState, setAuthState] = useState<AuthState>({
    userId: null,
    solanaPubkey: null,
    displayName: null,
    isAuthenticated: false,
    isLoading: true,
  });
  const [isAuthenticating, setIsAuthenticating] = useState(false);
  const syncingRef = useRef<string | null>(null);

  // Check existing session on mount
  useEffect(() => {
    let cancelled = false;
    async function check() {
      try {
        const res = await authApi.me();
        if (!cancelled && res.authenticated && res.user) {
          syncingRef.current = res.user.id;
          setAuthState({
            userId: res.user.id,
            solanaPubkey: res.user.solanaPubkey,
            displayName: res.user.displayName,
            isAuthenticated: true,
            isLoading: false,
          });
        } else if (!cancelled) {
          setAuthState((s) => ({ ...s, isLoading: false }));
        }
      } catch {
        if (!cancelled) {
          setAuthState((s) => ({ ...s, isLoading: false }));
        }
      }
    }
    check();
    return () => { cancelled = true; };
  }, []);

  // Auto-authenticate when wallet connects (SIWS)
  useEffect(() => {
    if (!connected || !publicKey || authState.isAuthenticated || isAuthenticating) return;
    signInSIWS();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [connected, publicKey]);

  // Auto-authenticate when Privy authenticates (social login)
  useEffect(() => {
    if (!privyReady || !privyAuthenticated || !privyUser || authState.isAuthenticated || isAuthenticating) return;

    const solanaWallet = privyWallets.find((w: any) => w.type === "solana");
    const solanaAddress = solanaWallet?.address ?? null;
    const email = privyUser.email?.address ?? null;
    const key = `privy_${privyUser.id}`;

    if (syncingRef.current === key) return;

    let cancelled = false;
    async function syncPrivy() {
      setIsAuthenticating(true);
      try {
        const res = await authApi.privySync("", privyUser!.id, email, solanaAddress);
        if (!cancelled && res.success) {
          syncingRef.current = key;
          setAuthState({
            userId: res.user.id,
            solanaPubkey: res.user.solanaPubkey ?? solanaAddress,
            displayName: res.user.displayName ?? email ?? solanaAddress,
            isAuthenticated: true,
            isLoading: false,
          });
        }
      } catch (err) {
        console.error("Privy sync failed:", err);
      } finally {
        setIsAuthenticating(false);
      }
    }
    syncPrivy();
    return () => { cancelled = true; };
  }, [privyReady, privyAuthenticated, privyUser, privyWallets]);

  // SIWS sign-in flow
  const signInSIWS = useCallback(async () => {
    if (!publicKey || !signMessage) return;
    setIsAuthenticating(true);
    try {
      const walletAddress = publicKey.toBase58();
      const challenge = await authApi.challenge(walletAddress);
      const messageBytes = new TextEncoder().encode(challenge.message);
      const signature = await signMessage(messageBytes);
      const signatureBase64 = btoa(String.fromCharCode(...signature));

      const result = await authApi.verify(
        walletAddress,
        signatureBase64,
        challenge.message,
        challenge.nonce
      );

      if (result.success) {
        syncingRef.current = result.user.id;
        setAuthState({
          userId: result.user.id,
          solanaPubkey: result.user.solanaPubkey,
          displayName: result.user.displayName ?? walletAddress,
          isAuthenticated: true,
          isLoading: false,
        });
      }
    } catch (err) {
      console.error("SIWS auth failed:", err);
    } finally {
      setIsAuthenticating(false);
    }
  }, [publicKey, signMessage]);

  const signOut = useCallback(async () => {
    syncingRef.current = null;
    try {
      await authApi.logout();
    } catch {}
    setAuthState({
      userId: null,
      solanaPubkey: null,
      displayName: null,
      isAuthenticated: false,
      isLoading: false,
    });
    if (privyAuthenticated && privyLogout) {
      privyLogout();
    }
    walletDisconnect();
  }, [walletDisconnect, privyAuthenticated, privyLogout]);

  return {
    ...authState,
    isAuthenticating,
    signInSIWS,
    signOut,
    // Expose Privy for social login (null if not configured)
    hasPrivy: privyReady,
    privyLogin: privyLogin,
    privyAuthenticated,
  };
}