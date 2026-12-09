import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { signOutOfLrs } from "../mapping/services/lrsService";
import { changePassword, login as loginRequest, logout as logoutRequest, refreshSession } from "./session";

const AuthContext = createContext(null);

export function can(user, code) {
  return Boolean(user?.permissions?.includes(code));
}

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let cancel = false;
    refreshSession()
      .then((next) => {
        if (!cancel) setUser(next);
      })
      .finally(() => {
        if (!cancel) setReady(true);
      });
    return () => {
      cancel = true;
    };
  }, []);

  useEffect(() => {
    if (!user || user.must_change_password) return undefined;
    const timer = window.setInterval(() => {
      refreshSession().then((next) => setUser(next));
    }, 10 * 60 * 1000);
    return () => window.clearInterval(timer);
  }, [user]);

  const login = useCallback(async (username, password) => {
    const next = await loginRequest(username, password);
    setUser(next);
    return next;
  }, []);

  const logout = useCallback(async () => {
    await logoutRequest();
    setUser(null);
    try {
      await signOutOfLrs();
    } catch {
      // The map portal session is cleared when ArcGIS is loaded.
    }
  }, []);

  const updatePassword = useCallback(async (currentPassword, newPassword) => {
    await changePassword(currentPassword, newPassword);
    setUser(null);
  }, []);

  const value = useMemo(
    () => ({ user, ready, login, logout, updatePassword }),
    [user, ready, login, logout, updatePassword],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const value = useContext(AuthContext);
  if (!value) throw new Error("useAuth must be used inside AuthProvider");
  return value;
}
