// The annual simulation loop: each year works are chosen and paid for, then every section deteriorates.
// It covers the road deterioration (RD) and works effects (WE) parts only, with the simple rules set on the
// Policy and costs screen. Road user effects and emissions are not modelled.
import type { Measure, Policy } from '../config/pavement'
import { isPoor, needsWork } from '../config/pavement'
import { measureFor, sectionPciCat, surfaceFamily, totalKm, wavg, type Section } from './pavement'

export type Works = Exclude<Measure, 'routine'>

/** The work a section would be given in a year, if any. `since` is the years since it last had works. */
export type Rule = (s: Section, year: number, p: Policy, since: number) => Works | null

/** The base case: routine maintenance only, so no works are paid for. */
export const noWorks: Rule = () => null
/** The standard measures: resurface Fair sections, rehabilitate Poor and Very Poor ones. */
export const policyRule = (s: Section, _year: number, p: Policy): Works | null => {
  const m = measureFor(s, p)
  return m && m !== 'routine' ? m : null
}
/** Nothing is done until a section is Poor, then it is rehabilitated. */
export const poorOnly: Rule = (s, _year, p) => (isPoor(sectionPciCat(s, p)) ? 'rehab' : null)
/** Everything Fair or worse is rebuilt in the first year; the standard measures follow. */
export const rehabNow: Rule = (s, year, p) => (year === 1 ? (needsWork(sectionPciCat(s, p)) ? 'rehab' : null) : policyRule(s, year, p))

export interface YearResult {
  /** 0 is the surveyed state; 1 onwards is the state at the end of that year. */
  year: number
  pci: number | null
  poorKm: number
  /** Spent in the year, RWF million. */
  cost: number
  km: number
  projects: number
  /** Cost of the works still due under the standard measures, RWF million. */
  backlog: number
  /** The works carried out in the year. */
  works: { section: Section; measure: Works; cost: number }[]
}

export interface Run {
  years: YearResult[]
  end: YearResult
  cost: number
  projects: number
  km: number
  lengthKm: number
  /** Every analysed section as it stands at the end of the period. */
  sections: Section[]
}

export interface Options {
  years: number
  /** Money available each year, RWF million. Unspent money is not carried over. */
  budget?: number
  rule?: Rule
  poorFirst?: boolean
}

export function simulate(sections: Section[], p: Policy, { years, budget = Infinity, rule = policyRule, poorFirst = false }: Options): Run {
  let state = sections.filter((s) => s.pci != null && s.lengthKm > 0)
  const lastWorks = new Map<number, number>()
  const measureYear = (year: number, cost: number, km: number, works: YearResult['works']): YearResult => ({
    year,
    cost,
    km,
    works,
    projects: works.length,
    pci: wavg(state, (s) => s.pci),
    poorKm: totalKm(state.filter((s) => isPoor(sectionPciCat(s, p)))),
    backlog: state.reduce((t, s) => {
      const m = policyRule(s, year, p)
      return m ? t + s.lengthKm * p.rate[m] : t
    }, 0),
  })

  const out: YearResult[] = [measureYear(0, 0, 0, [])]
  for (let year = 1; year <= years; year++) {
    // Choose within the budget by condition gained per RWF, optionally taking Poor sections first.
    const candidates = state.flatMap((s) => {
      const m = rule(s, year, p, year - (lastWorks.get(s.id) ?? -Infinity))
      if (!m) return []
      const cost = s.lengthKm * p.rate[m]
      const gain = s.lengthKm * Math.max(0, p.after[m] - s.pci!)
      return [{ section: s, id: s.id, m, cost, km: s.lengthKm, ratio: cost > 0 ? gain / cost : 0, poor: isPoor(sectionPciCat(s, p)) }]
    })
    candidates.sort((a, b) => (poorFirst && a.poor !== b.poor ? (a.poor ? -1 : 1) : b.ratio - a.ratio))
    let left = budget, cost = 0, km = 0
    const done = new Map<number, Works>()
    const works: YearResult['works'] = []
    for (const c of candidates) {
      if (c.cost > left + 1e-9) continue
      left -= c.cost
      cost += c.cost
      km += c.km
      done.set(c.id, c.m)
      lastWorks.set(c.id, year)
      works.push({ section: c.section, measure: c.m, cost: c.cost })
    }
    state = state.map((s) => {
      const m = done.get(s.id)
      const treated = m ? Math.max(s.pci!, p.after[m]) : s.pci!
      return { ...s, pci: Math.max(0, treated - p.loss[surfaceFamily(s).family]) }
    })
    out.push(measureYear(year, cost, km, works))
  }

  return {
    years: out,
    end: out[out.length - 1],
    cost: out.reduce((t, y) => t + y.cost, 0),
    projects: out.reduce((t, y) => t + y.projects, 0),
    km: out.reduce((t, y) => t + y.km, 0),
    lengthKm: totalKm(sections.filter((s) => s.pci != null && s.lengthKm > 0)),
    sections: state,
  }
}

/** Present value of the works spending at a yearly discount rate given in percent. */
export const presentCost = (run: Run, ratePct: number) => run.years.reduce((t, y) => t + y.cost / (1 + ratePct / 100) ** y.year, 0)

/** What a run achieves over the base case. */
export function compare(run: Run, base: Run) {
  // PCI points above the base case, times length, summed over the years: the condition the money bought.
  const gain = run.years.reduce((t, y, i) => t + ((y.pci ?? 0) - (base.years[i]?.pci ?? 0)) * run.lengthKm, 0)
  return {
    pci: run.end.pci != null && base.end.pci != null ? run.end.pci - base.end.pci : null,
    poorAvoidedKm: base.end.poorKm - run.end.poorKm,
    extraCost: run.cost - base.cost,
    gainPerCost: run.cost - base.cost > 0 ? gain / (run.cost - base.cost) : null,
  }
}
