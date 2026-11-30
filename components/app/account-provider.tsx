"use client";

import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { api } from "~/lib/api";

export interface Account {
  id: string;
  name: string;
  isBot: boolean;
  createdAt: number;
}

interface AccountCtx {
  account: Account | null;
  loading: boolean;
  start: (name: string) => Promise<void>;
  signOut: () => Promise<void>;
}

const Ctx = createContext<AccountCtx | null>(null);

/** The visitor's auth-light account (a display name and an httpOnly session cookie). */
export function AccountProvider({ children }: { children: ReactNode }) {
  const [account, setAccount] = useState<Account | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    api<{ account: Account | null }>("/api/session")
      .then((r) => setAccount(r.account))
      .catch(() => setAccount(null))
      .finally(() => setLoading(false));
  }, []);

  const start = useCallback(async (name: string) => {
    const r = await api<{ account: Account }>("/api/session", { body: { name } });
    setAccount(r.account);
  }, []);

  const signOut = useCallback(async () => {
    await api("/api/session", { method: "DELETE" });
    setAccount(null);
  }, []);

  return <Ctx.Provider value={{ account, loading, start, signOut }}>{children}</Ctx.Provider>;
}

export function useAccount(): AccountCtx {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error("useAccount outside AccountProvider");
  return ctx;
}
