import { useMemo, useState } from 'react'
import { Permit } from '../../auth/Access'
import { PERMISSIONS } from '../../auth/permissions'
import { CatPill, DataNotice, GoTo, Kpi, PageHead, YearSelect } from '../components/Common'
import { CAT, CAT_COLOURS } from '../config/pavement'
import { downloadCsv, fmt, range, rwfM } from '../lib/format'
import { MEASURE_LABEL, needsFor, sectionPciCat } from '../lib/pavement'
import { usePolicy } from '../lib/policy'
import { useSections } from '../lib/useSections'

type Filter = 'all' | 'resurf' | 'rehab'

export function Needs() {
  const data = useSections()
  const policy = usePolicy()
  const [f, setF] = useState<Filter>('all')

  const all = useMemo(() => needsFor(data.sections, policy), [data.sections, policy])
  const rehab = all.filter((n) => n.measure === 'rehab')
  const resurf = all.filter((n) => n.measure !== 'rehab')
  const list = f === 'all' ? all : f === 'rehab' ? rehab : resurf
  const sum = (xs: typeof all, k: 'cost' | 'lengthKm') => xs.reduce((t, n) => t + n[k], 0)
  const chip = (v: Filter, label: string) => <button key={v} className={`chip${f === v ? ' on' : ''}`} aria-pressed={f === v} onClick={() => setF(v)}>{label}</button>

  // Rehabilitation is spread over five years, worst first, so investigations can be planned.
  const perYear = Math.max(1, Math.ceil(rehab.length / 5))
  const years = Array.from({ length: 5 }, (_, i) => {
    const part = rehab.slice(i * perYear, (i + 1) * perYear)
    return { label: `Year ${i + 1}`, n: part.length, km: sum(part, 'lengthKm'), cost: sum(part, 'cost'), first: part[0] }
  })

  const exportList = () =>
    downloadCsv(`needs-${data.year ?? 'all'}.csv`,
      ['Rank', 'Road', 'From', 'To', 'Length km', 'PCI', 'Current surfacing', 'Recommended measure', 'Cost RWF M', 'Status'],
      all.map((n, i) => [i + 1, n.section.routeId, n.section.from, n.section.to, n.lengthKm.toFixed(3), n.section.pci, n.surface, MEASURE_LABEL[n.measure], n.cost.toFixed(2), 'Provisional']))

  return (
    <main className="page">
      <PageHead crumb="Needs" title="Resurfacing and rehabilitation needs">
        <YearSelect data={data} />
        <div className="chips" role="group" aria-label="Show">{chip('all', 'All needs')}{chip('resurf', 'Resurfacing')}{chip('rehab', 'Rehabilitation')}</div>
        <Permit permission={PERMISSIONS.pmsExport}>
          <button className="btn" onClick={exportList} disabled={all.length === 0}>Export needs list</button>
        </Permit>
      </PageHead>
      <DataNotice data={data} />

      <section className="kpis">
        <Kpi label="Sections with a need" value={fmt(all.length)} sub={`${rehab.length} rehabilitation · ${resurf.length} resurfacing`} />
        <Kpi label="Rehabilitation" value={rwfM(sum(rehab, 'cost'))} sub={`${fmt(sum(rehab, 'lengthKm'), 1)} km`} />
        <Kpi label="Resurfacing" value={rwfM(sum(resurf, 'cost'))} sub={`${fmt(sum(resurf, 'lengthKm'), 1)} km`} />
        <Kpi label="Total funding requirement" value={rwfM(sum(all, 'cost'))} sub="Unconstrained" />
      </section>

      <div className="cap-grid">
        <section className="card table-card">
          <h3>Provisional needs at network level</h3>
          <p className="muted-note">Ranked by condition, worst first. These results must be checked by panel inspection before they go into the programme.</p>
          <div className="table-scroll tall">
            <table className="data">
              <thead><tr><th>Rank</th><th>Road</th><th>From to</th><th className="num">Length (km)</th><th>PCI</th><th>Current surfacing</th><th>Recommended measure</th><th className="num">Cost (RWF M)</th><th>Status</th></tr></thead>
              <tbody>
                {list.map((n, i) => (
                  <tr key={n.section.id} style={{ cursor: 'default' }}>
                    <td>{i + 1}</td><td className="mono">{n.section.routeId}</td><td className="mono">{range(n.section.from, n.section.to)}</td>
                    <td className="num">{fmt(n.lengthKm, 2)}</td>
                    <td><CatPill cat={sectionPciCat(n.section, policy)} text={fmt(n.section.pci)} /></td>
                    <td>{n.surface}</td><td><strong>{MEASURE_LABEL[n.measure]}</strong></td>
                    <td className="num">{fmt(n.cost, 1)}</td><td><span className="pill warn">Provisional</span></td>
                  </tr>
                ))}
                {!data.loading && list.length === 0 && <tr><td colSpan={9} className="placeholder">No sections need works at the current thresholds.</td></tr>}
              </tbody>
            </table>
          </div>
          <p className="muted-note">Unit costs and thresholds are sample values (see Policy and costs). Surfacing comes from the pavement fields; where none is recorded, asphalt is assumed.</p>
        </section>

        <section className="card">
          <h3>Five-year rehabilitation programme</h3>
          <p className="muted-note">Structural needs, worst first, scheduled so that detailed investigations can be planned. Cost in RWF million.</p>
          <dl className="calc">
            {years.map((y) => (
              <div key={y.label}>
                <dt>{y.label}</dt>
                <dd>{y.n ? `${y.n} section${y.n === 1 ? '' : 's'} · ${fmt(y.km, 1)} km · ${fmt(y.cost, 1)}` : 'No candidate yet'}</dd>
              </div>
            ))}
          </dl>
        </section>

        <aside className="card">
          <h3>Remaining structural life</h3>
          <p className="muted-note">Years until PCI falls into the Poor class (below {policy.pci.paved.fair} paved, {policy.pci.unpaved.fair} unpaved) at the loss rate set on the Policy screen. Five worst sections.</p>
          <div className="trend">
            {all.slice(0, 5).map((n) => (
              <div key={n.section.id}>
                <div className="trend-row"><span className="mono">{n.section.routeId} {range(n.section.from, n.section.to)}</span><strong>{fmt(n.life, 1)} years</strong></div>
                <div className="bar-track"><div style={{ width: `${Math.min(100, (n.life / 15) * 100)}%`, background: CAT_COLOURS[n.life <= 3 ? CAT.poor : n.life <= 6 ? CAT.fair : CAT.good] }} /></div>
              </div>
            ))}
          </div>
        </aside>

        <GoTo links={[{ to: '/programme', label: 'Build the programme within a budget', primary: true }, { to: '/policy', label: 'Check unit costs and deterioration' }]} />
      </div>
    </main>
  )
}
