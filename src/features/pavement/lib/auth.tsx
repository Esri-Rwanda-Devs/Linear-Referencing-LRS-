/**
 * Pavement screens use the host RRMS session. This context does not sign in to ArcGIS.
 */
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useAuth as useHostAuth } from "../../auth/AuthContext";

export interface User {
  username: string;
  fullName: string;
  role: string;
  groups: string[];
}

interface AuthState {
  user: User | null;
  loading: boolean;
  /** Kept for API compatibility; prefer the host LoginGate. */
  login: (username: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthState | null>(null);

/** No-op — PMS no longer talks to a Django CSRF proxy. */
export const csrfHeaders = (): Record<string, string> => ({});

export function AuthProvider({ children }: { children: ReactNode }) {
  const host = useHostAuth();
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const queryClient = useQueryClient();

  useEffect(() => {
    const account = host.user;
    setUser(
      account
        ? {
            username: account.username,
            fullName: account.full_name || account.username,
            role: (account.roles || []).join(", "),
            groups: [],
          }
        : null,
    );
    setLoading(!host.ready);
  }, [host.user, host.ready]);

  useEffect(() => {
    const onExpired = () => {
      setUser(null);
      queryClient.clear();
    };
    window.addEventListener("session-expired", onExpired);
    return () => window.removeEventListener("session-expired", onExpired);
  }, [queryClient]);

  const login = useCallback(async (_username?: string, _password?: string) => {
    void _username;
    void _password;
    await host.login(_username || "", _password || "");
  }, [host]);

  const logout = useCallback(async () => {
    await host.logout();
    setUser(null);
    queryClient.clear();
  }, [host, queryClient]);

  return (
    <AuthContext.Provider value={{ user, loading, login, logout }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside AuthProvider");
  return ctx;
}
