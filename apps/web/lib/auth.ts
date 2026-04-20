"use client";

import { create } from "zustand";
import { useWallet } from "@solana/wallet-adapter-react";
import { useCallback, useEffect, useRef } from "react";
import { authApi, setToken, getToken } from "@/lib/api";
import { toast } from "sonner";

// ─── Shared auth store (Zustand) ─────────────────────────────────────────────

interface AuthState {
  userId: string | null;
  solanaPubkey: string | null;
  displayName: string | null;
  isAuthenticated: boolean;
  isLoading: boolean;
  isAuthenticating: boolean;
}

interface AuthActions {
  setAuthenticated: (user: {
    id: string;
    solanaPubkey: string;
    displayName: string | null;
  }) => void;
  setLoading: (loading: boolean) => void;
  setAuthenticating: (authenticating: boolean) => void;
  reset: () => void;
}

export const useAuthStore = create<AuthState & AuthActions>((set) => ({
  userId: null,
  solanaPubkey: null,
  displayName: null,
  isAuthenticated: false,
  isLoading: true,
  isAuthenticating: false,

  setAuthenticated: (user) =>
    set({
      userId: user.id,
      solanaPubkey: user.solanaPubkey,
      displayName: user.displayName,
      isAuthenticated: true,
      isLoading: false,
      isAuthenticating: false,
    }),
  setLoading: (loading) => set({ isLoading: loading }),
  setAuthenticating: (authenticating) => set({ isAuthenticating: authenticating }),
  reset: () =>
    set({
      userId: null,
      solanaPubkey: null,
      displayName: null,
      isAuthenticated: false,
      isLoading: false,
      isAuthenticating: false,
    }),
}));

// Privy is only available when NEXT_PUBLIC_PRIVY_APP_ID is set and not "demo".
const PRIVY_ENABLED =
  typeof window !== "undefined" &&
  !!process.env.NEXT_PUBLIC_PRIVY_APP_ID &&
  process.env.NEXT_PUBLIC_PRIVY_APP_ID !== "demo";

// Module-level lock
let _siwsInFlight = false;

// ─── Auth hook ───────────────────────────────────────────────────────────────

export function useAuth() {
  const { publicKey, connected, signMessage, disconnect: walletDisconnect } =
    useWallet();

  const {
    isAuthenticated,
    isLoading,
    isAuthenticating,
    setAuthenticated,
    setLoading,
    setAuthenticating,
    reset,
  } = useAuthStore();

  const sessionChecked = useRef(false);

  // ── Check existing session on mount ──────────────────────────────────────
  useEffect(() => {
    if (sessionChecked.current) return;
    sessionChecked.current = true;

    const token = getToken();
    if (!token) {
      setLoading(false);
      return;
    }

    let cancelled = false;
    (async () => {
      try {
        const res = await authApi.me();
        if (!cancelled && res.authenticated && res.user) {
          setAuthenticated({
            id: res.user.id,
            solanaPubkey: res.user.solanaPubkey,
            displayName: res.user.displayName,
          });
        } else if (!cancelled) {
          setToken(null);
          setLoading(false);
        }
      } catch {
        if (!cancelled) {
          setToken(null);
          setLoading(false);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // ── Auto-authenticate when wallet connects ───────────────────────────────
  useEffect(() => {
    if (isLoading || isAuthenticated || isAuthenticating) return;
    if (!connected || !publicKey) return;
    signInSIWS();
  }, [connected, publicKey, isLoading, isAuthenticated]); // eslint-disable-line react-hooks/exhaustive-deps

  // ── SIWS sign-in ─────────────────────────────────────────────────────────
  const signInSIWS = useCallback(async () => {
    if (!publicKey || !signMessage) return;
    if (_siwsInFlight) return;
    _siwsInFlight = true;
    setAuthenticating(true);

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
        challenge.nonce,
      );

      if (result.success) {
        setToken(result.token);
        setAuthenticated({
          id: result.user.id,
          solanaPubkey: result.user.solanaPubkey,
          displayName: result.user.displayName ?? walletAddress,
        });
        toast.success("Welcome to SRPNT");
      }
    } catch (err) {
      console.error("SIWS auth failed:", err);
      toast.error("Sign-in failed. Please try again.");
      setAuthenticating(false);
    } finally {
      _siwsInFlight = false;
    }
  }, [publicKey, signMessage, setAuthenticated, setAuthenticating]);

  // ── Sign out ─────────────────────────────────────────────────────────────
  const signOut = useCallback(async () => {
    setToken(null);
    reset();
    try {
      await authApi.logout();
    } catch {}
    walletDisconnect();
    toast.success("Disconnected");
  }, [walletDisconnect, reset]);

  return {
    userId: useAuthStore((s) => s.userId),
    solanaPubkey: useAuthStore((s) => s.solanaPubkey),
    displayName: useAuthStore((s) => s.displayName),
    isAuthenticated,
    isLoading,
    isAuthenticating,
    signInSIWS,
    signOut,
    // Privy is not active in dev (PRIVY_APP_ID=demo), so expose stubs
    hasPrivy: PRIVY_ENABLED,
    privyLogin: null as (() => void) | null,
  };
}
