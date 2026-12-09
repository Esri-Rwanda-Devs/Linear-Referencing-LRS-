import { useMemo, useState } from 'react'
import { Permit } from '../../auth/Access'
import { PERMISSIONS } from '../../auth/permissions'
import { DataNotice, PageHead, YearSelect } from '../components/Common'
import { MEASURE_LABEL, byRoad, measureFor, needsFor, plan, remainingLife, sectionLabel, type Section } from '../lib/pavement'
import { downloadCsv, fmt, range } from '../lib/format'
import { usePolicy } from '../lib/policy'
import { useSections } from '../lib/useSections'

const FIELD_LABELS: [keyof Section, string][] = [
  ['routeId', 'Route'], ['routeName', 'Route name'], ['roadCode', 'Road code'], ['linkName', 'Link name'], ['roadCategory', 'Road category'],
  ['pavementCategory', 'Pavement category'], ['pavementType', 'Pavement type'], ['surfaceType', 'Surface type'],
  ['iri', 'Roughness (IRI)'], ['iriRange', 'Roughness range'], ['pci', 'PCI'], ['pciRange', 'PCI range'], ['surveyYear', 'Survey year'],
]

export function Inventory() {
  const data = useSections()
  const policy = usePolicy()
  const [q, setQ] = useState('')
  const [selId, setSelId] = useState<number | null>(null)

  const secs = useMemo(() => [...data.sections].sort((a, b) => sectionLabel(a).localeCompare(sectionLabel(b), undefined, { numeric: true })), [data.sections])
  const shown = useMemo(() => {
    const t = q.trim().toLowerCase()
    return t ? secs.filter((s) => `${s.routeId} ${s.routeName} ${s.surfaceType ?? ''} ${s.pavementType ?? ''}`.toLowerCase().includes(t)) : secs
  }, [secs, q])
  const sel = secs.find((s) => s.id === selId) ?? null
  const needs = useMemo(() => needsFor(data.sections, policy), [data.sections, policy])
  const year = data.year ?? 'all'

  const hdm4 = () =>
    downloadCsv(`hdm4-pavement-${year}.csv`,
      ['Section ID', 'Route', 'From km', 'To km', 'Length km', 'Road category', 'Pavement category', 'Pavement type', 'Surface type', 'IRI', 'PCI', 'Survey year', 'Cracking', 'Ravelling', 'Potholes', 'Edge break', 'Bleeding', 'Depression', 'Shoving', 'Shoulder', 'Rutting'],
      secs.map((s) => [s.id, s.routeId, s.from, s.to, s.lengthKm, s.roadCategory, s.pavementCategory, s.pavementType, s.surfaceType, s.iri, s.pci, s.surveyYear,
        s.distress.cracking, s.distress.ravelling, s.distress.potholes, s.distress.edgebreak, s.distress.bleeding, s.distress.depression, s.distress.shoving, s.distress.shoulder, s.distress.rutting]))

  const needsCsv = (name: string, only?: 'rehab') => () =>
    downloadCsv(`${name}-${year}.csv`, ['Road', 'From', 'To', 'Length km', 'PCI', 'Measure', 'Cost RWF M'],
      needs.filter((n) => !only || n.measure === only).map((n) => [n.section.routeId, n.section.from, n.section.to, n.lengthKm.toFixed(3), n.section.pci, MEASURE_LABEL[n.measure], n.cost.toFixed(2)]))

  const total = needs.reduce((t, n) => t + n.cost, 0)
  const scenarios = () =>
    downloadCsv(`budget-scenarios-${year}.csv`, ['Share of need', 'Budget RWF M', 'Spent RWF M', 'Projects', 'Km treated', 'PCI after', 'Poor km not funded'],
      [20, 40, 60, 80, 100].map((p) => {
        const pl = plan(data.sections, needs, (total * p) / 100, false, policy)
        return [`${p}%`, ((total * p) / 100).toFixed(1), pl.spent.toFixed(1), pl.items.filter((i) => i.funded).length, pl.km.toFixed(1), pl.pciAfter?.toFixed(1), pl.poorLeftKm.toFixed(1)]
      }))
  const conditionReport = () =>
    downloadCsv(`network-condition-${year}.csv`, ['Road', 'Class', 'Paved km', 'Sections'],
      byRoad(data.sections).map((r) => [r.routeId, r.category, r.lengthKm.toFixed(2), r.sections.length]))

  const outputs: { n: string; m: string; run: () => void }[] = [
    { n: 'Network condition report', m: 'Condition description', run: conditionReport },
    { n: 'Resurfacing and rehabilitation needs list', m: 'Needs', run: needsCsv('needs') },
    { n: 'Rehabilitation needs (for the 5-year programme)', m: 'Pavement structure', run: needsCsv('rehabilitation', 'rehab') },
    { n: 'Budget scenario comparison', m: 'Optimisation', run: scenarios },
  ]

  return (
    <main className="page">
      <PageHead crumb="Inventory and outputs" title="Inventory, pavement data and outputs">
        <YearSelect data={data} />
      </PageHead>
      <DataNotice data={data} />

      <div className="cap-grid">
        <section className="card table-card inv">
          <div className="card-head">
            <h3>Pavement data</h3>
            <input className="input" style={{ maxWidth: 260 }} placeholder="Search road or surfacing" aria-label="Search pavement data" value={q} onChange={(e) => setQ(e.target.value)} />
          </div>
          <p className="muted-note">Held for every section on the Pavement Management layer. Select a row to see all its fields. {fmt(shown.length)} of {fmt(secs.length)} sections.</p>
          <div className="table-scroll tall">
            <table className="data">
              <thead><tr><th>Section</th><th>Pavement category</th><th>Surfacing</th><th>Survey year</th><th className="num">Remaining life (years)</th></tr></thead>
              <tbody>
                {shown.slice(0, 400).map((s) => (
                  <tr key={s.id} className={sel?.id === s.id ? 'sel' : ''} onClick={() => setSelId(s.id)}>
                    <td className="mono">{s.routeId} · {range(s.from, s.to)}</td><td>{s.pavementCategory ?? '—'}</td>
                    <td>{s.surfaceType ?? s.pavementType ?? '—'}</td><td>{s.surveyYear ?? '—'}</td>
                    <td className="num">{fmt(remainingLife(s, policy), 1)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {shown.length > 400 && <p className="muted-note">Showing the first 400. Narrow the search to see the rest, or export everything for HDM4.</p>}
        </section>

        <aside className="card">
          <h3>{sel ? `Section ${sel.routeId}` : 'Section details'}</h3>
          {sel ? (
            <>
              <div className="muted-note mono" style={{ marginTop: 0 }}>{range(sel.from, sel.to)} · {fmt(sel.lengthKm, 2)} km</div>
              {FIELD_LABELS.map(([k, label]) => <div className="kv" key={k}><span>{label}</span><span>{sel[k] == null || sel[k] === '' ? '—' : String(sel[k])}</span></div>)}
              <div className="sub-h">Distress</div>
              {Object.entries(sel.distress).map(([k, v]) => <div className="kv" key={k}><span style={{ textTransform: 'capitalize' }}>{k}</span><span>{v ?? '—'}</span></div>)}
              <div className="kv"><span>Suggested measure</span><strong>{(() => { const m = measureFor(sel, policy); return m ? MEASURE_LABEL[m] : '—' })()}</strong></div>
            </>
          ) : <div className="placeholder">Select a row to see the full record. Layer thicknesses, materials and traffic loading are not on this layer.</div>}
        </aside>

        <section className="card">
          <h3>HDM4 conversion</h3>
          <p className="muted-note">Packs the pavement data held here as a CSV for HDM4. The road location, unpaved and traffic sources are not connected, so only the Pavement Management layer is included.</p>
          <Permit permission={PERMISSIONS.pmsExport}>
            <button className="btn primary" onClick={hdm4} disabled={secs.length === 0}>Export for HDM4 ({fmt(secs.length)} sections)</button>
          </Permit>
        </section>

        <section className="card">
          <h3>Outputs</h3>
          <p className="muted-note">Produce results from any module as CSV.</p>
          <ul className="outputs">
            {outputs.map((o) => (
              <li key={o.n}><div><strong>{o.n}</strong><small>{o.m}</small></div><Permit permission={PERMISSIONS.pmsExport}><button className="btn sm" onClick={o.run} disabled={secs.length === 0}>Generate</button></Permit></li>
            ))}
          </ul>
          <p className="muted-note">The final priority list is exported from the Programme screen once projects are confirmed.</p>
        </section>
      </div>
    </main>
  )
}
