import { useEffect, useState } from 'react'

export type ThemeMode = 'light' | 'dark' | 'system'

function readSaved(): ThemeMode {
  try {
    const t = localStorage.getItem('theme')
    return t === 'light' || t === 'dark' ? t : 'system'
  } catch {
    return 'system'
  }
}

function apply(mode: ThemeMode) {
  const root = document.documentElement
  if (mode === 'system') root.removeAttribute('data-theme')
  else root.setAttribute('data-theme', mode)
  try {
    if (mode === 'system') localStorage.removeItem('theme')
    else localStorage.setItem('theme', mode)
  } catch {
    /* private mode: the choice just isn't remembered */
  }
}

const ICONS: Record<ThemeMode, JSX.Element> = {
  light: (
    <svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" aria-hidden>
      <circle cx="8" cy="8" r="3" /><path d="M8 1.5v1.6M8 12.9v1.6M1.5 8h1.6M12.9 8h1.6M3.4 3.4l1.1 1.1M11.5 11.5l1.1 1.1M3.4 12.6l1.1-1.1M11.5 4.5l1.1-1.1" />
    </svg>
  ),
  dark: (
    <svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" aria-hidden>
      <path d="M13.5 9.6A5.6 5.6 0 0 1 6.4 2.5a5.6 5.6 0 1 0 7.1 7.1z" />
    </svg>
  ),
  system: (
    <svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <rect x="1.8" y="2.5" width="12.4" height="8.4" rx="1.4" /><path d="M5.5 13.5h5M8 10.9v2.6" />
    </svg>
  ),
}

const LABELS: Record<ThemeMode, string> = { light: 'Light', dark: 'Dark', system: 'System' }

/** Three-way theme switch: Light, Dark, or follow the system. Remembered in the browser. */
export function ThemeToggle({ className = '' }: { className?: string }) {
  const [mode, setMode] = useState<ThemeMode>(readSaved)
  useEffect(() => apply(mode), [mode])

  return (
    <div className={`theme-toggle ${className}`} role="radiogroup" aria-label="Colour theme">
      {(['light', 'dark', 'system'] as ThemeMode[]).map((m) => (
        <button
          key={m}
          role="radio"
          aria-checked={mode === m}
          aria-label={LABELS[m]}
          title={LABELS[m]}
          className={mode === m ? 'on' : ''}
          onClick={() => setMode(m)}
        >
          {ICONS[m]}
        </button>
      ))}
    </div>
  )
}
