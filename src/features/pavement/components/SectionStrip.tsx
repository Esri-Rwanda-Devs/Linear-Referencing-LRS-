import { useMemo, useState } from 'react'
import { CAT_COLOURS, CAT_NAMES, NO_DATA_COLOUR, PCI_CATS, WORK_COLOURS, type Policy } from '../config/pavement'
import { runAlternative, type Alternative } from '../lib/appraisal'
import { fmt, range, rwfM } from '../lib/format'
import { measureFor, pciCat, surfaceOf, totalKm, type Section } from '../lib/pavement'
import type { Works } from '../lib/simulate'

const WORK: Record<Works, { short: string; name: string; colour: string }> = {
  reseal: { short: 'Reseal', name: 'Reseal', colour: WORK_COLOURS.reseal },
  overlay: { short: 'Overlay', name: 'Asphalt overlay', colour: WORK_COLOURS.overlay },
  rehab: { short: 'Rehab', name: 'Rehabilitation', colour: WORK_COLOURS.rehab },
}
const WORKS: Works[] = ['reseal', 'overlay', 'rehab']
const NO_WORK_COLOUR = '#c9d3d0'

interface Props {
  /** Every section of the road, in the project or not. */
  sections: Section[]
  excluded: number[]
  onExclude: (ids: number[]) => void
  policy: Policy
  alternative: Alternative
  years: number
  /** Calendar year of the first year of the analysis period. */
  first: number
}

const span = (s: Section) => ({ lo: Math.min(s.from!, s.to!), hi: Math.max(s.from!, s.to!) })

/**
 * The road drawn as straight bars along its chainage: condition today, the work each section needs, and the
 * condition afterwards. Clicking a section puts it in the project or takes it out.
 */
export function SectionStrip({ sections, excluded, onExclude, policy, alternative, years, first }: Props) {
  const [after, setAfter] = useState<'recommended' | 'alternative'>('recommended')
  const [year, setYear] = useState(1)
  const [hover, setHover] = useState<number | null>(null)
  const atYear = Math.min(year, years)

  // Longest first, so that a short section lying inside a longer one is drawn on top of it.
  const placed = useMemo(
    () => sections.filter((s) => s.from != null && s.to != null).sort((a, b) => span(b).hi - span(b).lo - (span(a).hi - span(a).lo)),
    [sections],
  )
  const start = Math.min(...placed.map((s) => span(s).lo))
  const end = Math.max(...placed.map((s) => span(s).hi))
  const total = Math.max(end - start, 0.001)
  const isIn = (s: Section) => !excluded.includes(s.id)
  const needOf = (s: Section): Works | null => { const m = measureFor(s, policy); return m && m !== 'routine' ? m : null }

  // Condition afterwards: either straight after each section gets the work it needs, or under the alternative.
  const later = useMemo(() => {
    const included = sections.filter((s) => !excluded.includes(s.id))
    const out = new Map<number, number | null>(sections.map((s) => [s.id, s.pci]))
    if (after === 'recommended') {
      for (const s of included) {
        const m = measureFor(s, policy)
        if (m && m !== 'routine' && s.pci != null) out.set(s.id, Math.max(s.pci, policy.after[m]))
      }
    } else {
      for (const s of runAlternative(alternative, included, policy, atYear).run.sections) out.set(s.id, s.pci)
    }
    return out
  }, [sections, excluded, policy, alternative, atYear, after])

  if (placed.length === 0) return <div className="placeholder">These sections have no measures to place on a bar.</div>

  const catOfValue = (s: Section, v: number | null | undefined) => (v == null ? null : pciCat(v, policy, surfaceOf(s)))
  const colour = (s: Section, v: number | null | undefined) => { const c = catOfValue(s, v); return c == null ? NO_DATA_COLOUR : CAT_COLOURS[c] }
  const name = (s: Section, v: number | null | undefined) => { const c = catOfValue(s, v); return c == null ? 'No data' : CAT_NAMES[c] }

  const chosen = sections.filter(isIn)
  const needs = WORKS.map((w) => {
    const list = chosen.filter((s) => needOf(s) === w)
    return { w, n: list.length, km: totalKm(list), cost: totalKm(list) * policy.rate[w] }
  })
  const needCost = needs.reduce((t, x) => t + x.cost, 0)
  const toggle = (id: number) => onExclude(excluded.includes(id) ? excluded.filter((x) => x !== id) : [...excluded, id])

  const rough = total / 8
  const power = 10 ** Math.floor(Math.log10(rough))
  const step = [1, 2, 5, 10].map((k) => k * power).find((v) => v >= rough)!
  const ticks = Array.from({ length: Math.floor(end / step) - Math.ceil(start / step) + 1 }, (_, i) => (Math.ceil(start / step) + i) * step)
  const pos = (v: number) => ((v - start) / total) * 100

  const rows: { key: string; label: string; fill: (s: Section) => string; text: (s: Section) => string }[] = [
    { key: 'today', label: 'Condition today', fill: (s) => colour(s, s.pci), text: (s) => fmt(s.pci) },
    { key: 'need', label: 'Work needed', fill: (s) => { const w = needOf(s); return s.pci == null ? NO_DATA_COLOUR : w ? WORK[w].colour : NO_WORK_COLOUR }, text: (s) => { const w = needOf(s); return w ? WORK[w].short : '' } },
    { key: 'after', label: after === 'recommended' ? 'After the works' : `End of ${first + atYear - 1}`, fill: (s) => colour(s, later.get(s.id)), text: (s) => fmt(later.get(s.id)) },
  ]
  const focus = sections.find((s) => s.id === hover)

  return (
    <div className="strip">
      <div className="strip-tools">
        <div className="seg seg-sm" role="group" aria-label="Condition afterwards">
          <button className={after === 'recommended' ? 'on' : ''} onClick={() => setAfter('recommended')}>Straight after the needed works</button>
          <button className={after === 'alternative' ? 'on' : ''} onClick={() => setAfter('alternative')}>Under “{alternative.name}”</button>
        </div>
        {after === 'alternative' && (
          <label className="strip-year">Year <strong>{first + atYear - 1}</strong>
            <input type="range" min={1} max={years} value={atYear} onChange={(e) => setYear(Number(e.target.value))} aria-label="Year shown" />
          </label>
        )}
        <span className="grow" />
        <button className="btn sm" onClick={() => onExclude([])}>All sections</button>
        <button className="btn sm" onClick={() => onExclude(sections.filter((s) => !needOf(s)).map((s) => s.id))}>Only those needing work</button>
      </div>

      {rows.map((r) => (
        <div key={r.key} className="strip-row">
          <span className="strip-label">{r.label}</span>
          <div className="strip-track" role="group" aria-label={r.label}>
            {placed.map((s) => {
              const { lo, hi } = span(s)
              const w = ((hi - lo) / total) * 100
              return (
                <button key={s.id} className={`strip-seg${isIn(s) ? '' : ' out'}${hover === s.id ? ' hot' : ''}`}
                  style={{ left: `${pos(lo)}%`, width: `${w}%`, background: r.fill(s) }}
                  aria-pressed={isIn(s)} aria-label={`${range(s.from, s.to)}, ${r.label} ${r.text(s) || 'no work'}`}
                  onMouseEnter={() => setHover(s.id)} onMouseLeave={() => setHover(null)} onFocus={() => setHover(s.id)} onBlur={() => setHover(null)}
                  onClick={() => toggle(s.id)}>
                  {w >= (r.key === 'need' ? 5 : 2.6) && <span>{r.text(s)}</span>}
                </button>
              )
            })}
          </div>
        </div>
      ))}
      <div className="strip-row" aria-hidden>
        <span />
        <div className="strip-axis">
          {ticks.map((t) => <span key={t} style={{ left: `${pos(t)}%` }}>{fmt(t, step < 1 ? 1 : 0)} km</span>)}
        </div>
      </div>

      <div className="strip-info" aria-live="polite">
        {focus ? (
          <>
            <strong className="mono">{range(focus.from, focus.to)}</strong> · {fmt(focus.lengthKm, 2)} km · Today PCI {fmt(focus.pci)} ({name(focus, focus.pci)})
            {' · '}{needOf(focus) ? `${WORK[needOf(focus)!].name}, ${rwfM(focus.lengthKm * policy.rate[needOf(focus)!])}` : 'No work needed'}
            {' → '}PCI {fmt(later.get(focus.id))} ({name(focus, later.get(focus.id))}){isIn(focus) ? '' : ' · not in the project'}
          </>
        ) : 'Point at a section for its details. Click it to take it out of the project or put it back.'}
      </div>

      <div className="strip-totals">
        {needs.map((x) => (
          <div key={x.w} style={{ borderLeftColor: WORK[x.w].colour }}>
            <span>{WORK[x.w].name}</span><strong>{fmt(x.km, 1)} km</strong><small>{x.n} section{x.n === 1 ? '' : 's'} · {rwfM(x.cost)}</small>
          </div>
        ))}
        <div style={{ borderLeftColor: 'var(--accent)' }}>
          <span>Needed works in the project</span><strong>{rwfM(needCost)}</strong><small>{chosen.length} of {sections.length} sections chosen · sample costs</small>
        </div>
      </div>

      <div className="legend" style={{ border: 0, padding: '8px 0 0' }}>
        <span><b>Condition</b></span>
        {PCI_CATS.map((c) => <span key={c}><i style={{ background: CAT_COLOURS[c] }} />{CAT_NAMES[c]}</span>)}
        <span><b>Work</b></span>
        {WORKS.map((w) => <span key={w}><i style={{ background: WORK[w].colour }} />{WORK[w].name}</span>)}
        <span><i style={{ background: NO_WORK_COLOUR }} />None needed</span>
      </div>
    </div>
  )
}
