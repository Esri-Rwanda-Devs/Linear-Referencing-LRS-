import { createStore } from './store'
import { DEFAULT_POLICY, type Policy } from '../config/pavement'

export interface ChangeLogEntry { text: string; user: string; at: string }

/** The maintenance policy: thresholds, unit costs and deterioration. Held in this browser until a shared store exists. */
export const policyStore = createStore<Policy>('pms.policy', DEFAULT_POLICY)
export const logStore = createStore<{ entries: ChangeLogEntry[] }>('pms.policy.log', { entries: [] })

// Settings saved before the five PCI classes held two PCI limits, and "PCI after works" values that
// would now leave a treated paved road still Fair. Drop the old limits and move untouched values on.
const saved = { ...policyStore.get() } as Policy & { pciGood?: number; pciPoor?: number }
if (saved.pciGood != null || saved.pciPoor != null) {
  delete saved.pciGood
  delete saved.pciPoor
  const a = saved.after
  if (a.reseal === 75 && a.overlay === 80 && a.rehab === 85) saved.after = DEFAULT_POLICY.after
  policyStore.set(saved)
}

export function logChange(text: string, user: string) {
  logStore.set((s) => ({ entries: [{ text, user, at: new Date().toISOString() }, ...s.entries].slice(0, 50) }))
}

export const usePolicy = () => policyStore.use()
