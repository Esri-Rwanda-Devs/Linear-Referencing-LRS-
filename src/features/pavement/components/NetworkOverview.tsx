import { CatPill, WeightedTip } from './Common'
import { Icons } from './Icons'
import { CAT_COLOURS, CAT_NAMES, needsWork, PCI_CATS } from '../config/pavement'
import { fmt, shares } from '../lib/format'
import { averagePciClass, pciCat, sectionPciCat, surfaceOf, totalKm, wavg, type Section } from '../lib/pavement'
import { usePolicy } from '../lib/policy'

const SURFACES = [
  { key: 'paved', name: 'Paved', icon: Icons.paved, colour: '#3b6fb6' },
  { key: 'unpaved', name: 'Unpaved', icon: Icons.unpaved, colour: '#a8742a' },
] as const

/**
 * The headline figures in one strip, read from left to right: how long the network is and what it is
 * made of, its average PCI, and how that length is spread over the five condition classes.
 */
export function NetworkOverview({ sections, roads, loading }: { sections: Section[]; roads: number; loading: boolean }) {
  const policy = usePolicy()
  const allKm = totalKm(sections)
  const surfaces = SURFACES.map((s) => {
    const list = sections.filter((x) => surfaceOf(x) === s.key)
    const km = totalKm(list)
    const avg = wavg(list, (x) => x.pci)
    return { ...s, km, avg, cat: avg == null ? null : pciCat(avg, policy, s.key) }
  })
  const surfaceShare = shares(surfaces.map((s) => s.km))

  const assessed = sections.filter((s) => s.pci != null)
  const ratedKm = totalKm(assessed)
  const average = wavg(assessed, (s) => s.pci)
  const overall = averagePciClass(assessed, policy)
  const classKm = PCI_CATS.map((c) => totalKm(assessed.filter((s) => sectionPciCat(s, policy) === c)))
  const classShare = shares(classKm)
  const classes = PCI_CATS.map((c, i) => ({ c, km: classKm[i], share: classShare[i] }))
  const needing = assessed.filter((s) => needsWork(sectionPciCat(s, policy))).length
  const icons = [Icons.excellent, Icons.good, Icons.fair, Icons.poor, Icons.veryPoor]

  // The panel washes in the class colour when the average is Fair or worse.
  const flag = needsWork(overall.cat) ? CAT_COLOURS[overall.cat!] : null

  return (
    <section className="card overview" aria-label="Network overview">
      <div className="ov-part">
        <div className="ov-label"><span className="ov-icon" style={{ color: '#0b6580' }}>{Icons.network}</span>Network length</div>
        <div className="ov-figure">
          <strong>{loading ? '…' : fmt(allKm, 1)}</strong><small>km</small>
          <span>{fmt(roads)} road{roads === 1 ? '' : 's'} · {fmt(sections.length)} sections</span>
        </div>
        <div className="ov-bar thin" aria-hidden>
          {surfaces.map((s) => s.km > 0 && <i key={s.key} style={{ flexGrow: s.km, background: s.colour }} title={`${s.name}: ${fmt(s.km, 1)} km`} />)}
        </div>
        <ul className="ov-split">
          {surfaces.map((s, i) => (
            <li key={s.key}>
              <span className="ov-icon" style={{ color: s.colour }}>{s.icon}</span>
              {s.name} <strong>{loading || !allKm ? '—' : `${fmt(surfaceShare[i], 1)}%`}</strong>
              <span>{fmt(s.km, 1)} km</span>
            </li>
          ))}
        </ul>
      </div>

      <div className={`ov-part${flag ? ' flagged' : ''}`} style={flag ? ({ '--tone': flag } as React.CSSProperties) : undefined}>
        <div className="ov-label"><span className="ov-icon" style={{ color: flag ?? '#0f8a8a' }}>{Icons.gauge}</span>Average PCI <WeightedTip /></div>
        <div className="ov-figure">
          <strong>{loading ? '…' : fmt(average, 1)}</strong><small>of 100</small>
          {overall.cat != null && (
            <span className="ov-rating">
              <CatPill cat={overall.cat} text={CAT_NAMES[overall.cat]} />
            </span>
          )}
        </div>
        {overall.mixed ? (
          <ul className="ov-surfaces">
            {surfaces.map((s) => s.avg != null && (
              <li key={s.key} title={`${s.name} roads are rated with the ${s.key} PCI limits`}>
                <span>{s.name} roads</span><strong>{fmt(s.avg, 1)}</strong>
                <CatPill cat={s.cat} text={s.cat == null ? 'No data' : CAT_NAMES[s.cat]} />
              </li>
            ))}
          </ul>
        ) : <div className="ov-note">Weighted by section length</div>}
      </div>

      <div className="ov-part ov-condition">
        <div className="ov-label">
          PCI condition <span className="ov-note">share of surveyed length</span>
          <span className="ov-action">{fmt(needing)} section{needing === 1 ? '' : 's'} need action</span>
        </div>
        <ul className="ov-classes">
          {classes.map((x) => (
            <li key={x.c} className={x.km > 0 ? '' : 'empty'} style={{ '--tone': CAT_COLOURS[x.c] } as React.CSSProperties}>
              <span className="ov-class"><span className="ov-icon">{icons[x.c]}</span>{CAT_NAMES[x.c]}</span>
              <strong>{loading || !ratedKm ? '—' : `${fmt(x.share, 1)}%`}</strong>
              <span>{fmt(x.km, 1)} km</span>
            </li>
          ))}
        </ul>
      </div>
    </section>
  )
}
