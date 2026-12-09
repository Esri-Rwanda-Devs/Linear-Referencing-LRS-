import { useMemo, useState } from 'react'
import { Permit } from '../../../auth/Access'
import { PERMISSIONS } from '../../../auth/permissions'
import { downloadCsv, fmt, range, rwfM } from '../../lib/format'
import { MEASURE_LABEL, totalKm, type Need } from '../../lib/pavement'
import { createStore } from '../../lib/store'
import type { Traffic } from '../../lib/traffic'
import { BudgetChips, PoorFirst, Stat, type BudgetState } from './shared'
import { isPoor } from '../../config/pavement'
import { sectionPciCat } from '../../lib/pavement'
import { usePolicy } from '../../lib/policy'

/** Projects the panel inspection has confirmed, kept per survey year in this browser. */
const confirmStore = createStore<{ ids: Record<string, boolean> }>('pms.confirmed', { ids: {} })

type Basis = 'traffic' | 'condition'

export function ProgrammeTab({ needs, traffic, year, state }: { needs: Need[]; traffic: Traffic; year: string | null; state: BudgetState }) {
  const policy = usePolicy()
  const { ids } = confirmStore.use()
  const { budget, totalNeed, setBudget, poorFirst } = state
  const [basisPick, setBasis] = useState<Basis | null>(null)
  const withTraffic = needs.filter((n) => traffic.bySection.has(n.section.id)).length
  const basis: Basis = basisPick ?? (withTraffic > 0 ? 'traffic' : 'condition')

  // Rank by what each RWF buys: condition gained over the length, and by default weighted by the traffic that uses it.
  const ranked = useMemo(() => {
    const rows = needs.map((n) => {
      const aadt = traffic.bySection.get(n.section.id)?.aadt ?? null
      const benefit = basis === 'condition' ? n.benefit : aadt == null ? null : n.benefit * aadt
      return { ...n, aadt, benefit_: benefit, ratio: benefit != null && n.cost > 0 ? benefit / n.cost : null, poor: isPoor(sectionPciCat(n.section, policy)) }
    })
    rows.sort((a, b) => (poorFirst && a.poor !== b.poor ? (a.poor ? -1 : 1) : (b.ratio ?? -1) - (a.ratio ?? -1)))
    let left = budget, cum = 0, cumBenefit = 0
    const best = Math.max(0, ...rows.map((r) => r.ratio ?? 0))
    const total = rows.reduce((t, r) => t + (r.benefit_ ?? 0), 0)
    return {
      total,
      rows: rows.map((r) => {
        const funded = r.cost <= left + 1e-9
        if (funded) left -= r.cost
        cum += r.cost
        cumBenefit += r.benefit_ ?? 0
        return { ...r, funded, cum, cumShare: total ? (cumBenefit / total) * 100 : 0, score: r.ratio != null && best ? (r.ratio / best) * 100 : null }
      }),
    }
  }, [needs, traffic.bySection, basis, budget, poorFirst, policy])

  const funded = ranked.rows.filter((r) => r.funded)
  const used = funded.reduce((t, r) => t + r.cost, 0)
  const bought = ranked.total ? (funded.reduce((t, r) => t + (r.benefit_ ?? 0), 0) / ranked.total) * 100 : 0
  const key = (id: number) => `${year}:${id}`
  const final = funded.filter((r) => ids[key(r.section.id)])
  const toggle = (id: number) => confirmStore.set((s) => ({ ids: { ...s.ids, [key(id)]: !s.ids[key(id)] } }))
  const missing = needs.length - withTraffic

  const exportFinal = () =>
    downloadCsv(`priority-list-${year ?? 'all'}.csv`,
      ['Order', 'Road', 'From', 'To', 'Measure', 'PCI', 'AADT', 'Cost RWF M'],
      final.map((r, n) => [n + 1, r.section.routeId, r.section.from, r.section.to, MEASURE_LABEL[r.measure], r.section.pci, r.aadt == null ? '' : Math.round(r.aadt), r.cost.toFixed(2)]))

  const nextYear = new Date().getFullYear() + 1

  return (
    <>
      <section className="card wide">
        <div className="card-head">
          <div><h3>Works programme {nextYear}</h3><p className="muted-note" style={{ margin: 0 }}>{fmt(needs.length)} candidate works from survey {year ?? '—'} · ranked by {basis === 'traffic' ? 'traffic-weighted condition' : 'condition'} gained per RWF</p></div>
          <div className="head-actions">
            <span className="muted-note" style={{ margin: 0 }}>Rank by</span>
            <div className="seg seg-sm" role="group" aria-label="Rank by">
              <button className={basis === 'traffic' ? 'on' : ''} disabled={withTraffic === 0} title={withTraffic === 0 ? 'No candidate has a traffic record' : undefined} onClick={() => setBasis('traffic')}>Traffic and condition</button>
              <button className={basis === 'condition' ? 'on' : ''} onClick={() => setBasis('condition')}>Condition only</button>
            </div>
          </div>
        </div>
        <div className="budget-row">
          <span>Budget for {nextYear}</span>
          <strong>{rwfM(budget)}</strong>
          <input type="range" aria-label="Budget in RWF million" min={0} max={Math.max(1, Math.ceil(totalNeed))} step={Math.max(1, Math.round(totalNeed / 200))} value={Math.min(budget, Math.ceil(totalNeed))} onChange={(e) => setBudget(Number(e.target.value))} />
        </div>
        <div className="budget-options"><BudgetChips {...state} /><PoorFirst {...state} /></div>
        {basis === 'traffic' && missing > 0 && <p className="muted-note">{fmt(missing)} candidate{missing === 1 ? ' has' : 's have'} no traffic record and rank last.</p>}
        {traffic.error && <div className="error-box" role="alert"><strong>Traffic information could not be loaded.</strong> {traffic.error.message}</div>}
      </section>

      <section className="wide ap-stats">
        <Stat label="Works funded" value={`${funded.length} of ${needs.length}`} sub={`${fmt(totalKm(funded.map((r) => r.section)), 1)} km treated`} />
        <Stat label="Budget used" value={rwfM(used)} sub={`Left: ${fmt(budget - used, 1)} M`} />
        <Stat strong label="Share of benefit bought" value={`${fmt(bought, 0)}%`} sub={basis === 'traffic' ? 'Traffic-weighted condition (not NPV)' : 'Condition gained (not NPV)'} />
        <Stat label="Unfunded need" value={rwfM(Math.max(0, totalNeed - used))} sub={`${needs.length - funded.length} works`} />
      </section>

      <section className="card table-card">
        <h3>Ranked candidates</h3>
        <div className="table-scroll tall">
          <table className="data">
            <thead><tr><th>Rank</th><th>Section · works</th><th className="num">AADT</th><th className="num">PCI</th><th className="num">Cost (RWF M)</th><th className="num">Value score</th><th className="num">Cumulative cost</th><th>Status</th><th>Panel inspection</th></tr></thead>
            <tbody>
              {ranked.rows.map((r, n) => (
                <tr key={r.section.id} style={{ cursor: 'default', background: r.funded ? undefined : 'var(--surface-2)' }}>
                  <td>{n + 1}</td>
                  <td><span className="mono">{r.section.routeId} {range(r.section.from, r.section.to)}</span><br /><span className="muted-note" style={{ margin: 0 }}>{MEASURE_LABEL[r.measure]}</span></td>
                  <td className="num">{r.aadt == null ? '—' : fmt(r.aadt)}</td><td className="num">{fmt(r.section.pci)}</td>
                  <td className="num">{fmt(r.cost, 1)}</td><td className="num">{r.score == null ? '—' : fmt(r.score, r.score < 10 ? 1 : 0)}</td><td className="num">{fmt(r.cum, 1)}</td>
                  <td><span className={`pill${r.funded ? '' : ' warn'}`}>{r.funded ? 'Funded' : 'Not funded'}</span></td>
                  <td>{r.funded && (
                    <button className={`chip${ids[key(r.section.id)] ? ' on' : ''}`} aria-pressed={!!ids[key(r.section.id)]} onClick={() => toggle(r.section.id)}>
                      {ids[key(r.section.id)] ? 'Confirmed' : 'Confirm after inspection'}
                    </button>
                  )}</td>
                </tr>
              ))}
              {needs.length === 0 && <tr><td colSpan={9} className="placeholder">No needs to fund.</td></tr>}
            </tbody>
          </table>
        </div>
        <p className="muted-note">Value score compares each work with the best one (100). It stands in for incremental NPV / cost, which needs road user costs.</p>
      </section>

      <section className="card">
        <h3>Efficiency frontier</h3>
        <p className="muted-note">Share of the total benefit bought as more money is spent in rank order. The flattening shows where extra money buys less.</p>
        <Frontier points={ranked.rows.map((r) => ({ cost: r.cum, share: r.cumShare }))} total={totalNeed} budget={budget} />
      </section>

      <section className="card">
        <h3>Approved work programme</h3>
        <p className="muted-note">Funded works confirmed by panel inspection.</p>
        <ol className="final-list">
          {final.map((r, n) => <li key={r.section.id}><span>{n + 1}</span><span className="mono">{r.section.routeId} {range(r.section.from, r.section.to)}</span><span>{fmt(r.cost, 1)}</span></li>)}
          {final.length === 0 && <li className="placeholder">None confirmed yet</li>}
        </ol>
        <p className="muted-note">{final.length} of {funded.length} funded works confirmed. Unconfirmed works stay provisional.</p>
        <Permit permission={PERMISSIONS.pmsExport}>
          <button className="btn primary" onClick={exportFinal} disabled={final.length === 0}>Export priority list</button>
        </Permit>
      </section>
    </>
  )
}

/** Cumulative benefit against cumulative cost, with a marker at the chosen budget. */
function Frontier({ points, total, budget }: { points: { cost: number; share: number }[]; total: number; budget: number }) {
  const W = 460, H = 230, L = 40, B = 28, T = 8, R = 10
  const x = (c: number) => L + (total ? Math.min(1, c / total) : 0) * (W - L - R)
  const y = (s: number) => T + (1 - s / 100) * (H - T - B)
  const line = [`${x(0)},${y(0)}`, ...points.map((p) => `${x(p.cost).toFixed(1)},${y(p.share).toFixed(1)}`)].join(' ')
  const within = points.filter((p) => p.cost <= budget + 1e-9).pop()?.share ?? 0
  const bx = x(budget)
  return (
    <svg viewBox={`0 0 ${W} ${H}`} width="100%" role="img" aria-label={`Efficiency frontier: spending ${fmt(budget)} million in rank order buys ${fmt(within, 0)}% of the total benefit`}>
      {[0, 25, 50, 75, 100].map((v) => <g key={v}><line x1={L} x2={W - R} y1={y(v)} y2={y(v)} className="yc-grid" /><text x={L - 6} y={y(v) + 4} textAnchor="end" className="yc-tick">{v}%</text></g>)}
      {[0, 0.5, 1].map((f) => <text key={f} x={x(total * f)} y={H - 8} textAnchor={f === 0 ? 'start' : f === 1 ? 'end' : 'middle'} className="yc-tick">{fmt(total * f)}{f === 1 ? ' M' : ''}</text>)}
      <polyline points={line} fill="none" stroke="var(--accent)" strokeWidth="2.5" strokeLinejoin="round" />
      <line x1={bx} x2={bx} y1={T} y2={H - B} className="yc-cross" />
      <circle cx={bx} cy={y(within)} r="5" fill="var(--accent)" className="yc-dot" />
      <text x={bx > W * 0.7 ? bx - 8 : bx + 8} y={Math.min(H - B - 8, y(within) + 16)} textAnchor={bx > W * 0.7 ? 'end' : 'start'} className="yc-tick">{fmt(within, 0)}% at this budget</text>
    </svg>
  )
}
