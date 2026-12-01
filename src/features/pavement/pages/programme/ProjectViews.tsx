// The parts of the Projects screen that show what each alternative does: the road's figures, the alternative
// cards, the section treatment plan, and the summary and timeline of the selected alternative.
import { CatPill } from '../../components/Common'
import { Icons } from '../../components/Icons'
import { CAT_COLOURS, CAT_NAMES, WORK_COLOURS, type Policy } from '../../config/pavement'
import { BASE_ID, type Alternative, type AlternativeRun } from '../../lib/appraisal'
import { fmt, range, rwfM } from '../../lib/format'
import { averagePciClass, byRoadAndMeasure, MEASURE_LABEL, pciCat, surfaceFamily, surfaceOf, totalKm, wavg, type Section } from '../../lib/pavement'
import type { Run, Works } from '../../lib/simulate'

const SHORT: Record<Works, string> = { reseal: 'Reseal', overlay: 'Asphalt overlay', rehab: 'Rehabilitation' }
const WORKS: Works[] = ['reseal', 'overlay', 'rehab']

interface Done { year: number; measure: Works; cost: number }

/** The works each section is given over the period, in year order. Sections with none are not listed. */
function worksBySection(run: Run) {
  const out = new Map<number, Done[]>()
  for (const y of run.years) {
    for (const w of y.works) out.set(w.section.id, [...(out.get(w.section.id) ?? []), { year: y.year, measure: w.measure, cost: w.cost }])
  }
  return out
}

/** How many sections, and what length, are given works at least once. */
function treated(run: Run) {
  const done = worksBySection(run)
  const list = run.sections.filter((s) => done.has(s.id))
  return { n: list.length, km: totalKm(list) }
}

export function RoadFigures({ sections, roadKm, aadt, loadingTraffic, policy }: {
  sections: Section[]; roadKm: number; aadt: number | null; loadingTraffic: boolean; policy: Policy
}) {
  const km = totalKm(sections)
  const pci = wavg(sections, (s) => s.pci)
  const { cat } = averagePciClass(sections, policy)
  const items = [
    { icon: Icons.paved, value: `${fmt(km, 1)} km`, label: roadKm - km > 0.05 ? `In the project, of ${fmt(roadKm, 1)} km` : 'Length assessed' },
    { icon: Icons.layers, value: fmt(sections.length), label: 'Sections' },
    { icon: Icons.car, value: aadt == null ? (loadingTraffic ? '…' : 'Not recorded') : fmt(aadt), label: 'AADT (vehicles a day)' },
    { icon: Icons.gauge, value: fmt(pci), label: 'Average PCI', cat },
  ]
  return (
    <section className="card wide ap-figs" aria-label="Project road today">
      {items.map((it) => (
        <div key={it.label} className="ap-fig" style={it.cat != null ? ({ '--tone': CAT_COLOURS[it.cat] } as React.CSSProperties) : undefined}>
          <span className="ap-fig-icon">{it.icon}</span>
          <div>
            <strong>{it.value}{it.cat != null && <CatPill cat={it.cat} text={CAT_NAMES[it.cat]} />}</strong>
            <span>{it.label}</span>
          </div>
        </div>
      ))}
    </section>
  )
}

export function AlternativeCards({ runs, selected, best, onSelect, describe, colour, policy, lastYear }: {
  runs: AlternativeRun[]; selected: string; best: string | undefined; onSelect: (id: string) => void
  describe: (a: Alternative) => string; colour: (i: number) => string; policy: Policy; lastYear: number
}) {
  return (
    <div className="alt-cards" role="group" aria-label="Alternatives">
      {runs.map((a, i) => {
        const t = treated(a.run)
        const { cat } = averagePciClass(a.run.sections, policy)
        const on = selected === a.id
        return (
          <button key={a.id} className={`alt-card${on ? ' on' : ''}`} aria-pressed={on} title={describe(a)} onClick={() => onSelect(a.id)}>
            <span className="alt-top">
              <b style={{ background: colour(i) }}>{String.fromCharCode(65 + i)}</b>
              <span>{a.name}</span>
              {best === a.id && <em className="alt-best">Best value</em>}
              {on && <em className="alt-on">Selected ✓</em>}
            </span>
            <small className="alt-desc">{describe(a)}</small>
            <strong className="alt-cost">{rwfM(a.run.cost)}</strong>
            <small>{t.km > 0 ? `${fmt(t.km, 1)} km treated` : a.id === BASE_ID ? 'Routine maintenance is not costed' : 'No section is treated'}</small>
            <span className="alt-pci">
              <span>PCI in {lastYear}: <b>{fmt(a.run.end.pci)}</b>{cat != null && ` ${CAT_NAMES[cat]}`}</span>
              <i><i style={{ width: `${Math.max(0, Math.min(100, a.run.end.pci ?? 0))}%`, background: cat == null ? 'var(--border)' : CAT_COLOURS[cat] }} /></i>
            </span>
          </button>
        )
      })}
    </div>
  )
}

export function TreatmentPlan({ road, sections, run, policy, first, lastYear, name }: {
  /** Every section of the road, which fixes the section numbers. */
  road: { routeId: string; sections: Section[] }
  /** The sections in the project. */
  sections: Section[]
  run: Run; policy: Policy; first: number; lastYear: number; name: string
}) {
  const numbers = new Map([...road.sections].sort(byRoadAndMeasure).map((s, i) => [s.id, `${road.routeId}-S${String(i + 1).padStart(2, '0')}`]))
  const done = worksBySection(run)
  const end = new Map(run.sections.map((s) => [s.id, s.pci]))
  const left = road.sections.length - sections.length
  const pill = (s: Section, v: number | null | undefined) => <CatPill cat={v == null ? null : pciCat(v, policy, surfaceOf(s))} text={fmt(v)} />

  return (
    <section className="card wide plan">
      <div className="card-head">
        <h3>Section treatment plan · {name}</h3>
        <span className="muted-note" style={{ margin: 0 }}>{left > 0 && `${left} section${left === 1 ? '' : 's'} left out of the project · `}Section numbers follow chainage order</span>
      </div>
      <div className="table-scroll">
        <table className="data">
          <thead><tr><th>Section</th><th>Chainage</th><th className="num">Length</th><th>PCI today</th><th>Works</th><th>Year</th><th>PCI after works</th><th>PCI in {lastYear}</th><th className="num">Cost</th></tr></thead>
          <tbody>
            {[...sections].sort(byRoadAndMeasure).map((s) => {
              const list = done.get(s.id) ?? []
              const one = list[0]
              // Straight after the first works: the section as it has worn until then, lifted to the works' PCI.
              const after = one ? Math.max(policy.after[one.measure], (s.pci ?? 0) - policy.loss[surfaceFamily(s).family] * (one.year - 1)) : null
              return (
                <tr key={s.id} className={one ? '' : 'routine'}>
                  <td className="mono">{numbers.get(s.id)}</td>
                  <td className="mono">{range(s.from, s.to)}</td>
                  <td className="num">{fmt(s.lengthKm, 2)} km</td>
                  <td>{pill(s, s.pci)}</td>
                  <td>
                    {list.length === 0 ? <span className="plan-none">Routine only</span>
                      : <span className="plan-works">{list.map((d) => <span key={d.year} style={{ '--tone': WORK_COLOURS[d.measure] } as React.CSSProperties}>{SHORT[d.measure]}</span>)}</span>}
                  </td>
                  <td>{list.length === 0 ? 'Every year' : list.map((d) => first + d.year - 1).join(', ')}</td>
                  <td>{after == null ? '—' : pill(s, after)}</td>
                  <td>{pill(s, end.get(s.id))}</td>
                  <td className="num">{list.length === 0 ? '—' : rwfM(list.reduce((t, d) => t + d.cost, 0))}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </section>
  )
}

export function AlternativeSummary({ run, name, sections, presentValue, discount }: {
  run: Run; name: string; sections: number; presentValue: number; discount: number
}) {
  const t = treated(run)
  const rows = [
    { icon: Icons.money, label: 'Estimated cost', value: rwfM(run.cost), sub: `${rwfM(presentValue)} present value at ${discount}%` },
    { icon: Icons.paved, label: 'Treated length', value: `${fmt(t.km, 1)} km` },
    { icon: Icons.good, label: 'Sections treated', value: fmt(t.n) },
    { icon: Icons.action, label: 'Routine-only sections', value: fmt(sections - t.n) },
  ]
  return (
    <section className="card ap-sum">
      <header><h3>Alternative summary</h3><span>{name}</span></header>
      <dl>
        {rows.map((r) => (
          <div key={r.label}>
            <span className="ap-fig-icon">{r.icon}</span>
            <div><dt>{r.label}</dt><dd>{r.value}</dd>{r.sub && <small>{r.sub}</small>}</div>
          </div>
        ))}
      </dl>
    </section>
  )
}

export function MaintenanceTimeline({ run, first, lastYear }: { run: Run; first: number; lastYear: number }) {
  const years = run.years.filter((y) => y.works.length > 0).map((y) => ({
    year: first + y.year - 1,
    works: WORKS.map((w) => {
      const list = y.works.filter((x) => x.measure === w)
      return { w, n: list.length, km: totalKm(list.map((x) => x.section)), cost: list.reduce((t, x) => t + x.cost, 0) }
    }).filter((x) => x.n > 0),
  }))
  return (
    <section className="card ap-time">
      <h3>Maintenance timeline</h3>
      <ol>
        {years.map((y) => (
          <li key={y.year} style={{ '--tone': WORK_COLOURS[y.works[y.works.length - 1].w] } as React.CSSProperties}>
            <strong>{y.year}</strong>
            {y.works.map((x) => <span key={x.w} title={`${x.n} section${x.n === 1 ? '' : 's'}, ${rwfM(x.cost)}`}>{SHORT[x.w]} ({fmt(x.km, 1)} km)</span>)}
          </li>
        ))}
        <li style={{ '--tone': '#98a6a3' } as React.CSSProperties}>
          <strong>{first}–{lastYear}</strong>
          <span>{MEASURE_LABEL.routine}, every year (not costed)</span>
        </li>
      </ol>
    </section>
  )
}
