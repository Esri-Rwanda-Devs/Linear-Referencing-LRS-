import { useSyncExternalStore } from 'react'

/**
 * A tiny shared value kept in localStorage, so every screen sees the same choice (survey year, policy
 * set-up, confirmed projects) and it survives a reload. When storage is blocked it works in memory only.
 */
export function createStore<T>(key: string, initial: T) {
  const subs = new Set<() => void>()
  let value = initial
  try {
    const raw = localStorage.getItem(key)
    if (raw) value = { ...(typeof initial === 'object' && initial !== null ? initial : {}), ...JSON.parse(raw) } as T
  } catch { /* unreadable or blocked: start from the defaults */ }

  const get = () => value
  const set = (next: T | ((prev: T) => T)) => {
    value = typeof next === 'function' ? (next as (p: T) => T)(value) : next
    try { localStorage.setItem(key, JSON.stringify(value)) } catch { /* private mode: not remembered */ }
    subs.forEach((f) => f())
  }
  const subscribe = (f: () => void) => {
    subs.add(f)
    return () => { subs.delete(f) }
  }
  const use = () => useSyncExternalStore(subscribe, get)
  return { get, set, use }
}
