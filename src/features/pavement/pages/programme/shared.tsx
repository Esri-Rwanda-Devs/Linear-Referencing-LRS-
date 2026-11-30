import { useState } from 'react'
import { YearChart, type YearSeries } from '../../components/YearChart'
import { fmt, rwfM } from '../../lib/format'
import { createStore } from '../../lib/store'
import type { Run } from '../../lib/simulate'

export type Tab = 'network' | 'project' | 'programme' | 'strategy'

/** The analysis being looked at and the settings the screens share, remembered between visits. */
export const viewStore = createStore<{ tab: Tab; years: number; discount: number }>('pms.appraisal', { tab: 'project', years: 20, discount: 12 })

/** Annual budgets offered, as a share of the works needed today. */
export const SHARES = [5, 10, 20, 40, 100]

const round = (v: number) => (v >= 100 ? Math.round(v / 100) * 100 : Math.round(v))
export const budgetLevels = (totalNeed: number) => SHARES.map((pct) => ({ pct, budget: pct === 100 ? Math.ceil(totalNeed) : round((totalNeed * pct) / 100) }))

export interface BudgetState {
  budget: number
  totalNeed: number
  setBudget: (v: number) => void
  poorFirst: boolean
  setPoorFirst: (v: boolean) => void
}

export function BudgetChips({ budget, totalNeed, setBudget }: BudgetState) {
  const [custom, setCustom] = useState('')
  return (
    <div className="chips" role="group" aria-label="Annual budget">
      {budgetLevels(totalNeed).map((s) => (
        <button key={s.pct} className={`chip${budget === s.budget ? ' on' : ''}`} aria-pressed={budget === s.budget} title={`${s.pct}% of the works needed today`}
          onClick={() => { setCustom(''); setBudget(s.budget) }}>
          {fmt(s.budget)}{s.pct === 100 ? ' (all)' : ''}
        </button>
      ))}
      <input className="input budget-input" inputMode="decimal" placeholder="Other budget" aria-label="Other budget in RWF million" value={custom}
        onChange={(e) => {
          setCustom(e.target.value)
          const v = parseFloat(e.target.value.replace(/,/g, ''))
          if (Number.isFinite(v)) setBudget(Math.max(0, v))
        }} />
    </div>
  )
}

export function PoorFirst({ poorFirst, setPoorFirst }: BudgetState) {
  return (
    <div className="toggle-row">Fund Poor sections first
      <button className={`switch${poorFirst ? ' on' : ''}`} role="switch" aria-checked={poorFirst} aria-label="Fund Poor sections first" onClick={() => setPoorFirst(!poorFirst)} />
    </div>
  )
}

/** A value that cannot be calculated yet, with what it is waiting for. */
export function Pending({ children }: { children: string }) {
  return <span className="pending" title={children}>Not available</span>
}

export function Stat({ label, value, sub, strong }: { label: string; value: React.ReactNode; sub?: string; strong?: boolean }) {
  return (
    <div className={`card ap-stat${strong ? ' strong' : ''}`}>
      <span>{label}</span>
      <strong>{value}</strong>
      {sub && <small>{sub}</small>}
    </div>
  )
}

export type Metric = 'pci' | 'poorKm' | 'cost'
const METRICS: { key: Metric; label: string }[] = [
  { key: 'pci', label: 'PCI' },
  { key: 'poorKm', label: 'Poor length (km)' },
  { key: 'cost', label: 'Spending (RWF M)' },
]
/** Parts of the framework that would give further curves, shown so the gap is visible. */
const NOT_MODELLED = ['IRI', 'Cracking', 'Rutting', 'Road user cost']

export function ConditionCurves({ lines }: { lines: (Omit<YearSeries, 'values'> & { run: Run })[] }) {
  const [metric, setMetric] = useState<Metric>('pci')
  const label = METRICS.find((m) => m.key === metric)!.label
  return (
    <>
      <div className="curve-tabs">
        <div className="seg seg-sm" role="group" aria-label="Show">
          {METRICS.map((m) => <button key={m.key} className={metric === m.key ? 'on' : ''} aria-pressed={metric === m.key} onClick={() => setMetric(m.key)}>{m.label}</button>)}
          {NOT_MODELLED.map((m) => <button key={m} disabled title="Not modelled yet">{m}</button>)}
        </div>
      </div>
      <YearChart title={label} max={metric === 'pci' ? 100 : undefined} format={(v) => (metric === 'cost' ? rwfM(v).replace('RWF ', '') : fmt(v, metric === 'poorKm' && v > 0 && v < 10 ? 1 : 0))}
        series={lines.map(({ run, ...s }) => ({ ...s, values: run.years.map((y) => y[metric]) }))} />
    </>
  )
}
