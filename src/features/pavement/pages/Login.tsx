import { useState, type FormEvent } from 'react'
import { useAuth } from '../lib/auth'
import { ThemeToggle } from '../components/ThemeToggle'

export function Login() {
  const { login } = useAuth()
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setError(null)
    try {
      await login(username, password)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sign-in failed')
      setPassword('')
    } finally {
      setBusy(false)
    }
  }

  return (
    <main className="login-page">
      <ThemeToggle className="login-theme" />
      <form className="card login-card" onSubmit={submit}>
        <div className="brand login-brand">
          <img className="brand-logo login-logo" src="/logo.png" alt="" width="56" height="56" />
          <span>RAMS <small>· Pavement Management</small></span>
        </div>
        <h1>Sign in</h1>
        <p className="login-sub">Use your ArcGIS portal account.</p>

        {error && <div className="error-box" role="alert">{error}</div>}

        <label className="field"><span>Username</span>
          <input className="input" autoComplete="username" autoFocus required value={username} onChange={(e) => setUsername(e.target.value)} />
        </label>
        <label className="field"><span>Password</span>
          <input className="input" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
        </label>
        <button className="btn primary login-btn" disabled={busy || !username || !password}>
          {busy ? 'Signing in…' : 'Sign in'}
        </button>
      </form>
    </main>
  )
}
