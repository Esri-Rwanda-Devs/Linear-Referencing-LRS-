import { useMemo } from 'react'
import { Permit } from '../../../auth/Access'
import { PERMISSIONS } from '../../../auth/permissions'
import { PERIODS } from '../../components/FlowChart'
import { Icons } from '../../components/Icons'
import type { Policy } from '../../config/pavement'
import { downloadCsv, fmt } from '../../lib/format'
import type { Section } from '../../lib/pavement'
import { compare, noWorks, simulate } from '../../lib/simulate'
import { BudgetChips, budgetLevels, ConditionCurves, PoorFirst, type BudgetState } from './shared'

/** Network, multi-year: how condition develops when the same budget is spent every year. */
export function StrategyTab({ sections, policy, year, years, onYears, state }: {
  sections: Section[]; policy: Policy; year: string | null; years: number; onYears: (n: number) => void; state: BudgetState
}) {
  const { budget, totalNeed, poorFirst } = state
  const base = useMemo(() => simulate(sections, policy, { years, rule: noWorks }), [sections, policy, years])
  const levels = useMemo(
    () => budgetLevels(totalNeed).map((s, i) => ({
      key: `s${s.pct}`, label: `${fmt(s.budget)}${s.pct === 100 ? ' (all)' : ''} a year`, budget: s.budget, colour: `var(--seq-${i + 1})`,
      run: simulate(sections, policy, { years, budget: s.budget, poorFirst }),
    })),
    [sections, policy, years, poorFirst, totalNeed],
  )
  const own = useMemo(() => simulate(sections, policy, { years, budget, poorFirst }), [sections, policy, years, budget, poorFirst])
  const rows = [
    { key: 'base', label: 'Base case (routine only)', budget: 0, colour: 'var(--muted)', run: base },
    ...levels,
    ...(levels.some((l) => l.budget === budget) || budget === 0 ? [] : [{ key: 'own', label: `${fmt(budget)} a year (yours)`, budget, colour: 'var(--alt-2)', run: own }]),
  ]
  const isChosen = (r: (typeof rows)[number]) => r.key !== 'base' && r.budget === budget
  const exportStrategy = () =>
    downloadCsv(`strategy-${years}-years-${year ?? 'all'}.csv`,
      ['Annual budget RWF M', 'Year', 'Average PCI', 'Poor km', 'Spent RWF M', 'Works', 'Km treated', 'Works still due RWF M'],
      rows.flatMap((r) => r.run.years.map((y) => [r.budget, y.year, y.pci?.toFixed(1), y.poorKm.toFixed(2), y.cost.toFixed(1), y.projects, y.km.toFixed(2), y.backlog.toFixed(1)])))

  return (
    <>
      <section className="card wide">
        <div className="card-head">
          <div><h3>Annual budget (RWF million)</h3><p className="muted-note" style={{ margin: 0 }}>Spent each year across the network. Works needed today: {fmt(totalNeed)} M.</p></div>
          <div className="seg seg-sm" role="group" aria-label="Analysis period">
            {PERIODS.map((n) => <button key={n} className={years === n ? 'on' : ''} aria-pressed={years === n} onClick={() => onYears(n)}>{n} years</button>)}
          </div>
        </div>
        <div className="budget-options"><BudgetChips {...state} /><PoorFirst {...state} /></div>
      </section>
      <section className="card wide">
        <h3>Network over {years} years</h3>
        <ConditionCurves lines={rows.map((r) => ({ key: r.key, label: r.label, colour: r.colour, dashed: r.key === 'base', strong: isChosen(r), run: r.run }))} />
      </section>
      <section className="card table-card">
        <div className="card-head">
          <h3>Budget levels compared · year {years}</h3>
          <Permit permission={PERMISSIONS.pmsExport}>
            <button className="btn sm primary map-btn" onClick={exportStrategy}>{Icons.download}Export CSV</button>
          </Permit>
        </div>
        <div className="table-scroll">
          <table className="data">
            <thead><tr><th>Annual budget</th><th className="num">Spent in {years} years (RWF M)</th><th className="num">Average PCI</th><th className="num">Against base case</th><th className="num">Poor length (km)</th><th className="num">Works still due (RWF M)</th></tr></thead>
            <tbody>
              {rows.map((r) => {
                const v = compare(r.run, base)
                return (
                  <tr key={r.key} className={isChosen(r) ? 'sel' : ''} onClick={() => r.key !== 'base' && state.setBudget(r.budget)}>
                    <td><span className="dot" style={{ background: r.colour }} />{r.label}</td>
                    <td className="num">{fmt(r.run.cost, 0)}</td>
                    <td className="num">{fmt(r.run.end.pci, 1)}</td>
                    <td className="num">{r.key === 'base' || v.pci == null ? '—' : `+${fmt(v.pci, 1)}`}</td>
                    <td className="num">{fmt(r.run.end.poorKm, 1)}</td>
                    <td className="num">{fmt(r.run.end.backlog, 0)}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
        <p className="muted-note">Indicative only: deterioration, unit costs and PCI after works are sample values. Money not spent in a year is not carried over, so a work dearer than the annual budget is never selected.</p>
      </section>
    </>
  )
}
