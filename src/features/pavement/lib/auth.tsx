/**
 * Shared LRS portal login for Pavement Management.
 * The host LoginGate / IdentityManager session is the only sign-in path —
 * PMS does not show its own login screen.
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
import {
  readStoredUser,
  signInToLrs,
  signOutOfLrs,
  watchStoredUser,
} from "../../mapping/services/lrsService";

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

function toUser(
  profile: { username?: string; fullName?: string; role?: string } | null,
): User | null {
  if (!profile?.username) return null;
  return {
    username: String(profile.username),
    fullName: String(profile.fullName || profile.username),
    role: String(profile.role || ""),
    groups: [],
  };
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(() => toUser(readStoredUser()));
  const [loading, setLoading] = useState(!readStoredUser());
  const queryClient = useQueryClient();

  useEffect(() => watchStoredUser((profile) => setUser(toUser(profile))), []);

  useEffect(() => {
    let dead = false;
    signInToLrs()
      .then((session) => {
        if (!dead) setUser(toUser(session.profile || readStoredUser()));
      })
      .catch(() => {
        if (!dead) setUser(null);
      })
      .finally(() => {
        if (!dead) setLoading(false);
      });
    return () => {
      dead = true;
    };
  }, []);

  useEffect(() => {
    const onExpired = () => {
      setUser(null);
      queryClient.clear();
    };
    window.addEventListener("session-expired", onExpired);
    return () => window.removeEventListener("session-expired", onExpired);
  }, [queryClient]);

  const login = useCallback(async (_username?: string, _password?: string) => {
    // Credentials are unused — host LoginGate / IdentityManager owns the portal session.
    void _username;
    void _password;
    const session = await signInToLrs();
    setUser(toUser(session.profile || readStoredUser()));
  }, []);

  const logout = useCallback(async () => {
    await signOutOfLrs();
    setUser(null);
    queryClient.clear();
  }, [queryClient]);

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
