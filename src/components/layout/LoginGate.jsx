import { useState } from "react";
import { useAuth } from "../../features/auth/AuthContext";

export default function LoginGate() {
  const { user, ready, login, updatePassword } = useAuth();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [currentPassword, setCurrentPassword] = useState("");
  const [nextPassword, setNextPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");

  if (!ready || (user && !user.must_change_password)) return null;

  const submitLogin = (event) => {
    event.preventDefault();
    setBusy(true);
    setNotice("");
    login(username.trim(), password)
      .catch((error) => setNotice(error.message || "Sign in failed."))
      .finally(() => {
        setPassword("");
        setBusy(false);
      });
  };

  const submitPassword = (event) => {
    event.preventDefault();
    setBusy(true);
    setNotice("");
    updatePassword(currentPassword, nextPassword)
      .catch((error) => setNotice(error.message || "Could not change the password."))
      .finally(() => {
        setCurrentPassword("");
        setNextPassword("");
        setBusy(false);
      });
  };

  return (
    <div className="login-gate" role="dialog" aria-modal="true" aria-labelledby="login-gate-title">
      <form
        className="login-gate-card"
        onSubmit={user?.must_change_password ? submitPassword : submitLogin}
      >
        <img className="login-gate-logo" src="/logo.png" alt="RTDA" />
        <h2 id="login-gate-title">{user?.must_change_password ? "Change password" : "Sign in"}</h2>
        <p>
          {user?.must_change_password
            ? "Use at least 12 characters with upper and lower case, a digit, and a symbol. Do not reuse a recent password."
            : "Sign in with your account."}
        </p>
        {user?.must_change_password ? (
          <>
            <label>
              Current password
              <input
                type="password"
                autoComplete="current-password"
                value={currentPassword}
                onChange={(event) => setCurrentPassword(event.target.value)}
                required
              />
            </label>
            <label>
              New password
              <input
                type="password"
                autoComplete="new-password"
                value={nextPassword}
                onChange={(event) => setNextPassword(event.target.value)}
                required
                minLength={12}
              />
            </label>
          </>
        ) : (
          <>
            <label>
              Username
              <input
                type="text"
                autoComplete="username"
                value={username}
                onChange={(event) => setUsername(event.target.value)}
                required
              />
            </label>
            <label>
              Password
              <input
                type="password"
                autoComplete="current-password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                required
              />
            </label>
          </>
        )}
        {notice && <p className="login-gate-note">{notice}</p>}
        <button type="submit" className="profile-logout" disabled={busy}>
          {busy ? "Please wait…" : user?.must_change_password ? "Save password" : "Sign in"}
        </button>
      </form>
    </div>
  );
}
