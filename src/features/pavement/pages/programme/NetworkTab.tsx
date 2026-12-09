import { useMemo, useState } from 'react'
import { Permit } from '../../../auth/Access'
import { PERMISSIONS } from '../../../auth/permissions'
import { CatPill } from '../../components/Common'
import { SectionMap } from '../../components/SectionMap'
import { BASIC_CATS, CAT_NAMES } from '../../config/pavement'
import { downloadCsv, fmt, range } from '../../lib/format'
import { byRoadAndMeasure, colourOfCat, iriCat, legendFor, nameOfCat, totalKm, type NetworkRoad, type Section } from '../../lib/pavement'
import { usePolicy } from '../../lib/policy'
import type { Traffic } from '../../lib/traffic'

const NOT_RECORDED = <span className="pending" title="Not in the pavement or traffic layers">Not recorded</span>

/** The analysis inputs, section by section: the pavement layer, with traffic from the Traffic Information layer. */
export function NetworkTab({ sections, network, traffic, year, onAddToProject }: {
  sections: Section[]; network: NetworkRoad[]; traffic: Traffic; year: string | null; onAddToProject: (s: Section) => void
}) {
  const policy = usePolicy()
  const [search, setSearch] = useState('')
  const [cls, setCls] = useState('all')
  const [surface, setSurface] = useState('all')
  const [band, setBand] = useState('all')
  const [selId, setSelId] = useState<number | null>(null)

  const ordered = useMemo(() => [...sections].sort(byRoadAndMeasure), [sections])
  const classes = useMemo(() => [...new Set(sections.map((s) => s.roadCategory))].sort(), [sections])
  const surfaces = useMemo(() => [...new Set(sections.map((s) => s.surfaceType ?? 'Not recorded'))].sort(), [sections])
  const bandOf = (s: Section) => (s.iri == null ? null : iriCat(s.iri, policy))
  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase()
    return ordered.filter((s) =>
      (!q || s.routeId.toLowerCase().includes(q) || s.routeName.toLowerCase().includes(q) || s.linkName.toLowerCase().includes(q)) &&
      (cls === 'all' || s.roadCategory === cls) &&
      (surface === 'all' || (s.surfaceType ?? 'Not recorded') === surface) &&
      (band === 'all' || nameOfCat(s.iri == null ? null : iriCat(s.iri, policy)) === band))
  }, [ordered, search, cls, surface, band, policy])
  const sel = filtered.find((s) => s.id === selId) ?? filtered[0] ?? null
  const t = sel ? traffic.bySection.get(sel.id) : undefined
  const km = totalKm(sections)
  const covered = (pick: (s: Section) => boolean) => (km ? Math.round((totalKm(sections.filter(pick)) / km) * 100) : 0)
  const aadtText = (s: Section) => { const x = traffic.bySection.get(s.id); return x ? fmt(x.aadt) : traffic.loading ? '…' : '—' }

  const exportInputs = () =>
    downloadCsv(`appraisal-sections-${year ?? 'all'}.csv`,
      ['Section ID', 'Road', 'From km', 'To km', 'Length km', 'Road class', 'Surface', 'PCI', 'IRI', 'Cracking', 'Rutting', 'AADT', 'Traffic year', 'Heavy vehicles %', 'Traffic growth % a year'],
      filtered.map((s) => {
        const x = traffic.bySection.get(s.id)
        return [s.id, s.routeId, s.from, s.to, s.lengthKm, s.roadCategory, s.surfaceType, s.pci, s.iri, s.distress.cracking, s.distress.rutting,
          x ? Math.round(x.aadt) : '', x?.surveyYear, x?.heavyPct?.toFixed(1), x?.growth?.toFixed(1)]
      }))

  return (
    <>
      <section className="card wide ap-bar">
        <input className="input" placeholder="Search road or link" aria-label="Search" value={search} onChange={(e) => setSearch(e.target.value)} />
        <label className="inline-field">Road class
          <select className="select" value={cls} onChange={(e) => setCls(e.target.value)}><option value="all">All classes</option>{classes.map((c) => <option key={c}>{c}</option>)}</select>
        </label>
        <label className="inline-field">Surface
          <select className="select" value={surface} onChange={(e) => setSurface(e.target.value)}><option value="all">All surfaces</option>{surfaces.map((c) => <option key={c}>{c}</option>)}</select>
        </label>
        <label className="inline-field">Condition (IRI)
          <select className="select" value={band} onChange={(e) => setBand(e.target.value)}>
            <option value="all">All bands</option>{BASIC_CATS.map((c) => <option key={c}>{CAT_NAMES[c]}</option>)}<option>No data</option>
          </select>
        </label>
        <span className="ap-cover">PCI {covered((s) => s.pci != null)}% · IRI {covered((s) => s.iri != null)}% · Traffic {traffic.loading ? '…' : `${covered((s) => traffic.bySection.has(s.id))}%`} of length</span>
        <Permit permission={PERMISSIONS.pmsExport}>
          <button className="btn sm" onClick={exportInputs} disabled={filtered.length === 0}>Export sections</button>
        </Permit>
      </section>
      {traffic.error && <div className="error-box wide" role="alert"><strong>Traffic information could not be loaded.</strong> {traffic.error.message}</div>}

      <div className="ap-split wide">
        <section className="card map-card">
          <h3>Network map · coloured by IRI</h3>
          <div className="ap-map">
            <SectionMap network={network} sections={filtered} colourOf={(s) => colourOfCat(bandOf(s))}
              tipOf={(s) => `${s.routeId} · ${range(s.from, s.to)} · IRI ${fmt(s.iri, 1)}`}
              selectedId={selId} focusRoute={null} onSelect={(s) => setSelId(s?.id ?? null)} showNames />
          </div>
          <div className="legend" style={{ border: 0, padding: '10px 0 0' }}>
            {legendFor('iri', policy, filtered).map((l) => <span key={l.cat}><i style={{ background: colourOfCat(l.cat) }} />{l.label}</span>)}
          </div>
        </section>
        <aside className="card ap-detail">
          {sel ? (
            <>
              <div className="ap-detail-head">
                <div><strong className="mono">{sel.routeId}</strong><span>{range(sel.from, sel.to)} · {fmt(sel.lengthKm, 2)} km</span></div>
                <CatPill cat={bandOf(sel)} text={nameOfCat(bandOf(sel))} />
              </div>
              <dl>
                <div><dt>Surface</dt><dd>{sel.surfaceType ?? NOT_RECORDED}</dd></div>
                <div><dt>Road class</dt><dd>{sel.roadCategory}</dd></div>
                <div><dt>AADT · growth</dt><dd>{t ? `${fmt(t.aadt)} · ${t.growth == null ? 'growth unknown' : `${fmt(t.growth, 1)}% a year`}` : traffic.loading ? '…' : 'No traffic record'}</dd></div>
                <div><dt>Traffic year · heavy</dt><dd>{t ? `${t.surveyYear} · ${t.heavyPct == null ? '—' : `${fmt(t.heavyPct, 0)}% trucks`}` : '—'}</dd></div>
                <div><dt>PCI</dt><dd>{fmt(sel.pci)}</dd></div>
                <div><dt>IRI</dt><dd>{sel.iri == null ? '—' : `${fmt(sel.iri, 1)} m/km`}</dd></div>
                <div><dt>Cracking · rutting</dt><dd>{sel.distress.cracking ?? '—'} · {sel.distress.rutting ?? '—'}</dd></div>
                <div><dt>Carriageway width</dt><dd>{NOT_RECORDED}</dd></div>
                <div><dt>Structural number (SNP)</dt><dd>{NOT_RECORDED}</dd></div>
                <div><dt>Climate zone</dt><dd>{NOT_RECORDED}</dd></div>
                <div><dt>Last works</dt><dd>{NOT_RECORDED}</dd></div>
              </dl>
              <button className="btn primary" onClick={() => onAddToProject(sel)}>Add to a project</button>
            </>
          ) : <div className="placeholder">No section matches the filters.</div>}
        </aside>
      </div>

      <section className="card table-card">
        <div className="card-head"><h3>Sections</h3><span className="muted-note" style={{ margin: 0 }}>{fmt(filtered.length)} shown · survey {year ?? '—'}</span></div>
        <div className="table-scroll tall">
          <table className="data">
            <thead><tr><th>Road</th><th>From to</th><th className="num">Length (km)</th><th>Surface</th><th className="num">AADT</th><th className="num">PCI</th><th className="num">IRI</th><th>Cracking</th><th>Rutting</th><th>Band</th></tr></thead>
            <tbody>
              {filtered.map((s) => (
                <tr key={s.id} className={sel?.id === s.id ? 'sel' : ''} onClick={() => setSelId(s.id)}>
                  <td className="mono">{s.routeId}</td><td className="mono">{range(s.from, s.to)}</td><td className="num">{fmt(s.lengthKm, 2)}</td>
                  <td>{s.surfaceType ?? '—'}</td><td className="num">{aadtText(s)}</td><td className="num">{fmt(s.pci)}</td><td className="num">{fmt(s.iri, 1)}</td>
                  <td>{s.distress.cracking ?? '—'}</td><td>{s.distress.rutting ?? '—'}</td>
                  <td><CatPill cat={bandOf(s)} text={nameOfCat(bandOf(s))} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </>
  )
}
