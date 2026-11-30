import { useMemo, useState } from 'react'
import { CatPill, DataNotice, GoTo, PageHead, YearSelect } from '../components/Common'
import { DISTRESS_GROUPS } from '../config/pavement'
import { fmt, range } from '../lib/format'
import { byRoad, catOf, distressCat, nameOfCat } from '../lib/pavement'
import { usePolicy } from '../lib/policy'
import { useSections } from '../lib/useSections'

/**
 * Shows the recorded visual assessment and measurements of each section. The connection to the
 * service is read-only, so new assessments and survey files are entered in ArcGIS, not here.
 */
export function Assessment() {
  const data = useSections()
  const policy = usePolicy()
  const roads = useMemo(() => byRoad(data.sections), [data.sections])
  const [routeId, setRouteId] = useState<string | null>(null)
  const [secId, setSecId] = useState<number | null>(null)

  const road = roads.find((r) => r.routeId === routeId) ?? roads[0] ?? null
  const sec = road?.sections.find((s) => s.id === secId) ?? road?.sections[0] ?? null

  const marked = sec ? DISTRESS_GROUPS.flatMap((g) => g.items).filter((i) => distressCat(sec.distress[i.key]) !== 0 && sec.distress[i.key]).length : 0
  const totalEl = DISTRESS_GROUPS.reduce((n, g) => n + g.items.length, 0)

  return (
    <main className="page">
      <PageHead crumb="Assessment" title="Section assessment">
        <YearSelect data={data} />
      </PageHead>
      <DataNotice data={data} />

      <div className="info-box">
        Assessments and survey files are held in the ArcGIS service. This connection is read-only, so this screen shows what was recorded. It cannot capture or change values.
      </div>

      <div className="assess-grid">
        <aside className="side">
          <div className="card">
            <h3>Section</h3>
            <label className="field"><span>Road</span>
              <select className="select" value={road?.routeId ?? ''} onChange={(e) => { setRouteId(e.target.value); setSecId(null) }}>
                {roads.map((r) => <option key={r.routeId} value={r.routeId}>{r.routeId} · {r.sections.length} sections</option>)}
              </select>
            </label>
            <ol className="rank">
              {road?.sections.map((s) => (
                <li key={s.id}>
                  <button className={sec?.id === s.id ? 'sel' : ''} onClick={() => setSecId(s.id)}>
                    <span className="swatch" style={{ background: s.pci == null ? 'var(--muted)' : undefined }} />
                    <span className="name mono">{range(s.from, s.to)}</span>
                    <span>{s.pci == null ? '—' : `PCI ${fmt(s.pci)}`}</span>
                    <span />
                  </button>
                </li>
              ))}
            </ol>
          </div>
        </aside>

        <section className="card">
          {sec ? (
            <>
              <div className="card-head">
                <h3>Visual assessment</h3>
                <span className="muted-note" style={{ margin: 0 }}>{marked} of {totalEl} elements show a defect</span>
              </div>
              <div className="kv"><span>Section</span><strong className="mono">{sec.routeId} · {range(sec.from, sec.to)} · {fmt(sec.lengthKm, 2)} km</strong></div>
              <div className="kv"><span>Survey year</span><span>{sec.surveyYear ?? '—'}</span></div>

              {DISTRESS_GROUPS.map((g) => (
                <div key={g.title}>
                  <div className="sub-h">{g.title}</div>
                  {g.items.map((it) => {
                    const v = sec.distress[it.key]
                    const c = distressCat(v)
                    return (
                      <div className="el-row" key={it.key}>
                        <span>{it.label}</span>
                        {v ? <CatPill cat={c} text={v} /> : <span className="muted-note" style={{ margin: 0 }}>Not recorded</span>}
                      </div>
                    )
                  })}
                </div>
              ))}
            </>
          ) : <div className="placeholder">No sections to show.</div>}
        </section>

        <aside className="side">
          <div className="card">
            <h3>Measurements for this section</h3>
            {sec ? (
              <>
                <div className="stats">
                  <div className="stat"><div className="label">PCI</div><div className="value">{fmt(sec.pci)}</div><CatPill cat={catOf(sec, 'pci', policy)} text={sec.pciRange ?? nameOfCat(catOf(sec, 'pci', policy))} /></div>
                  <div className="stat"><div className="label">Roughness IRI (m/km)</div><div className="value">{fmt(sec.iri, 1)}</div><CatPill cat={catOf(sec, 'iri', policy)} text={sec.iriRange ?? nameOfCat(catOf(sec, 'iri', policy))} /></div>
                </div>
                <div className="kv"><span>Pavement category</span><span>{sec.pavementCategory ?? '—'}</span></div>
                <div className="kv"><span>Pavement type</span><span>{sec.pavementType ?? '—'}</span></div>
                <div className="kv"><span>Surface type</span><span>{sec.surfaceType ?? '—'}</span></div>
                <div className="kv"><span>Link</span><span>{sec.linkName || '—'}</span></div>
                <p className="muted-note">Deflection and macro texture depth are not part of this layer.</p>
              </>
            ) : <div className="placeholder">Choose a section.</div>}
          </div>
          <div className="card">
            <h3>What happens next</h3>
            <ol className="steps-list">
              <li>Recorded assessments feed the condition map and summary.</li>
              <li>Needs are worked out from the condition of each section.</li>
            </ol>
          </div>
          <GoTo links={[{ to: '/needs', label: 'Go to needs', primary: true }]} />
        </aside>
      </div>
    </main>
  )
}
