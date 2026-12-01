// Project alternatives: each is a set of works items, scheduled for a year or triggered by condition.
import type { Policy } from '../config/pavement'
import { createStore } from './store'
import { simulate, type Run, type Works } from './simulate'
import type { Section } from './pavement'

export interface WorksItem {
  id: string
  work: Works
  mode: 'scheduled' | 'responsive'
  /** Scheduled: the year of the analysis period (1 is the first). */
  year: number
  /** Responsive: carried out when PCI is at or below this... */
  trigger: number
  /** ...and at least this many years after the section's last works. */
  gap: number
}

export interface Alternative { id: string; name: string; items: WorksItem[] }

export interface Project {
  alternatives: Alternative[]
  /** Section ids left out of the project; every other section of the road is in it. */
  excluded: number[]
}

const STRENGTH: Record<Works, number> = { reseal: 1, overlay: 2, rehab: 3 }

export const newId = () => Math.random().toString(36).slice(2, 9)

export const newItem = (work: Works, mode: WorksItem['mode'], year = 1, trigger = 60, gap = 5): WorksItem => ({ id: newId(), work, mode, year, trigger, gap })

export const BASE_ID = 'base'

export const defaultProject = (): Project => ({
  excluded: [],
  alternatives: [
    { id: BASE_ID, name: 'Base case', items: [] },
    { id: 'alt1', name: 'Reseal then overlay', items: [newItem('reseal', 'scheduled', 3), newItem('overlay', 'scheduled', 9)] },
    { id: 'alt2', name: 'Overlay now', items: [newItem('overlay', 'scheduled', 1), newItem('reseal', 'responsive', 1, 60, 5)] },
  ],
})

/** Projects saved in this browser, one per road. */
export const projectStore = createStore<{ roads: Record<string, Project> }>('pms.projects', { roads: {} })

export interface AlternativeRun extends Alternative {
  run: Run
  /** Years in which each works item was carried out on at least one section. */
  fired: Map<string, Set<number>>
}

/** Runs one alternative with no budget limit. When two items fall in the same year, the stronger work is done. */
export function runAlternative(alt: Alternative, sections: Section[], policy: Policy, years: number): AlternativeRun {
  const fired = new Map<string, Set<number>>()
  const run = simulate(sections, policy, {
    years,
    rule: (s, year, _p, since) => {
      const due = alt.items.filter((i) => (i.mode === 'scheduled' ? i.year === year : s.pci! <= i.trigger && since >= i.gap))
      const pick = due.sort((a, b) => STRENGTH[b.work] - STRENGTH[a.work])[0]
      if (!pick) return null
      fired.set(pick.id, (fired.get(pick.id) ?? new Set()).add(year))
      return pick.work
    },
  })
  return { ...alt, run, fired }
}
