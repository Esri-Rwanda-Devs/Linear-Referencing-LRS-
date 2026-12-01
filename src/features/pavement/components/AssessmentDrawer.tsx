import { useEffect } from 'react'
import { CatPill } from './Common'
import { BASIC_CATS, CAT, CAT_COLOURS, CAT_NAMES, DISTRESS_GROUPS, type Cat } from '../config/pavement'
import { fmt, range } from '../lib/format'
import { catOf, colourOfCat, distressCat, MEASURE_LABEL, measureFor, nameOfCat, remainingLife, surfaceOf, type Section } from '../lib/pavement'
import { usePolicy } from '../lib/policy'

interface Props {
  section: Section
  /** All sections of the same road, in road order, for stepping along it. */
  siblings: Section[]
  onSelect: (s: Section) => void
  onClose: () => void
}

/**
 * A score on its whole scale: coloured zones for each status and a marker where the section sits,
 * so the distance to the next status can be read at a glance.
 */
function ScaleBar({ name, value, shown, unit, max, zones, cat, status }: {
  name: string; value: number | null; shown: string; unit?: string; max: number
  /** Zones from left to right: where each ends, and its status. */
  zones: { to: number; cat: Cat }[]
  cat: Cat | null; status: string
}) {
  const at = value == null ? null : Math.max(0, Math.min(100, (value / max) * 100))
  return (
    <div className="sb">
      <div className="sb-top">
        <span className="sb-name">{name}</span>
        <strong>{shown}{unit && <small>{unit}</small>}</strong>
        <CatPill cat={cat} text={status} />
      </div>
      <div className="sb-track" role="img" aria-label={`${name} ${shown}${unit ?? ''}, ${status}`}>
        {zones.map((z, i) => <i key={i} style={{ width: `${((z.to - (zones[i - 1]?.to ?? 0)) / max) * 100}%`, background: CAT_COLOURS[z.cat] }} />)}
        {at != null && <b style={{ left: `${at}%` }} />}
      </div>
      <div className="sb-ticks" aria-hidden>
        <span style={{ left: 0 }}>0</span>
        {zones.slice(0, -1).map((z) => <span key={z.to} style={{ left: `${(z.to / max) * 100}%` }}>{fmt(z.to, z.to % 1 ? 1 : 0)}</span>)}
        <span style={{ left: '100%' }}>{fmt(max, 0)}</span>
      </div>
    </div>
  )
}

/** The full recorded assessment of one section, in a panel beside the map. */
export function AssessmentDrawer({ section: s, siblings, onSelect, onClose }: Props) {
  const policy = usePolicy()

  useEffect(() => {
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [onClose])

  const at = siblings.findIndex((x) => x.id === s.id)
  const pciC = catOf(s, 'pci', policy)
  const iriC = catOf(s, 'iri', policy)
  const items = DISTRESS_GROUPS.flatMap((g) => g.items)
  // Only values the app can read are counted as a defect; unreadable or empty ones are listed apart.
  const counts = BASIC_CATS.map((c) => ({ c, n: items.filter((i) => distressCat(s.distress[i.key]) === c).length })).reverse()
  const unknown = items.length - counts.reduce((t, x) => t + x.n, 0)
  const surface = surfaceOf(s)
  const limits = policy.pci[surface]
  const measure = measureFor(s, policy)
  const life = remainingLife(s, policy)
  const iriMax = Math.ceil(Math.max(policy.iriFair * 1.6, (s.iri ?? 0) * 1.1))

  return (
    <aside className="assess-drawer" aria-label={`Assessment of ${s.routeId} ${range(s.from, s.to)}`}>
      <header className="as-head">
        <div className="as-title">
          <strong className="mono">{s.routeId}</strong>
          <span className="mono">{range(s.from, s.to)} · {fmt(s.lengthKm, 2)} km</span>
        </div>
        <div className="as-nav">
          <button aria-label="Previous section" title="Previous section" disabled={at <= 0} onClick={() => onSelect(siblings[at - 1])}>‹</button>
          <span>{at + 1} / {siblings.length}</span>
          <button aria-label="Next section" title="Next section" disabled={at < 0 || at >= siblings.length - 1} onClick={() => onSelect(siblings[at + 1])}>›</button>
        </div>
        <button className="fp-btn" aria-label="Close assessment" onClick={onClose}>×</button>
      </header>

      {/* Keyed by section, so stepping along the road fades the new figures in. */}
      <div className="as-body" key={s.id}>
        <ScaleBar name={`PCI · ${surface} road`} value={s.pci} shown={fmt(s.pci)} max={100} cat={pciC} status={nameOfCat(pciC)}
          zones={[{ to: limits.poor, cat: CAT.veryPoor }, { to: limits.fair, cat: CAT.poor }, { to: limits.good, cat: CAT.fair }, { to: limits.excellent, cat: CAT.good }, { to: 100, cat: CAT.excellent }]} />
        <ScaleBar name="Roughness (IRI)" value={s.iri} shown={fmt(s.iri, 1)} unit="m/km" max={iriMax} cat={iriC} status={nameOfCat(iriC)}
          zones={[{ to: policy.iriGood, cat: CAT.good }, { to: policy.iriFair, cat: CAT.fair }, { to: iriMax, cat: CAT.poor }]} />

        <div className="as-count">
          <span>Distresses</span>
          {counts.map(({ c, n }) => <span key={c} className="as-chip"><i style={{ background: CAT_COLOURS[c] }} />{n} {CAT_NAMES[c]}</span>)}
          {unknown > 0 && <span className="as-chip"><i />{unknown} no record</span>}
        </div>

        {DISTRESS_GROUPS.map((g) => (
          <section key={g.title}>
            <h4>{g.title}</h4>
            {g.items.map((it) => {
              const v = s.distress[it.key]
              const c = distressCat(v)
              return (
                <div key={it.key} className={`as-row${c === CAT.poor ? ' bad' : ''}`}>
                  <span className="as-name">{it.label}</span>
                  {/* Severity meter: one step is Good, two Fair, three Poor. */}
                  <span className="as-meter" aria-hidden>
                    {BASIC_CATS.map((step) => <i key={step} style={c != null && step <= c ? { background: colourOfCat(c) } : undefined} />)}
                  </span>
                  <span className="as-value">{v ?? '—'}</span>
                </div>
              )
            })}
          </section>
        ))}

        <section>
          <h4>Pavement</h4>
          <dl className="as-facts">
            <div><dt>Category</dt><dd>{s.pavementCategory ?? '—'}</dd></div>
            <div><dt>Type</dt><dd>{s.pavementType ?? '—'}</dd></div>
            <div><dt>Surface</dt><dd>{s.surfaceType ?? '—'}</dd></div>
            <div><dt>Road class</dt><dd>{s.roadCategory}</dd></div>
            <div><dt>Link</dt><dd>{s.linkName || '—'}</dd></div>
            <div><dt>Survey year</dt><dd>{s.surveyYear ?? '—'}</dd></div>
          </dl>
        </section>
      </div>

      <footer className="as-measure" title="Sample rules, set on Policy and costs">
        <div><span>Suggested measure</span><strong>{measure ? MEASURE_LABEL[measure] : 'No survey data'}</strong></div>
        <div><span>Remaining life</span><strong>{life == null ? '—' : `${fmt(life, 1)} y`}</strong></div>
      </footer>
    </aside>
  )
}
