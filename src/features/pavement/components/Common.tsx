import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { useSections } from '../lib/useSections'
import type { Cat } from '../config/pavement'

type Sections = ReturnType<typeof useSections>

export function PageHead({ crumb, title, children }: { crumb: string; title: string; children?: ReactNode }) {
  return (
    <div className="page-head">
      <div>
        <div className="crumbs">Pavement Management / {crumb}</div>
        <h1>{title}</h1>
      </div>
      {children && <div className="actions">{children}</div>}
    </div>
  )
}

export function YearSelect({ data }: { data: Sections }) {
  if (data.years.length === 0) return null
  return (
    <label className="inline-field">Survey year
      <select className="select" value={data.year ?? ''} onChange={(e) => data.setYear(e.target.value)}>
        {data.years.map((y) => <option key={y} value={y}>{y}</option>)}
      </select>
    </label>
  )
}

export function Kpi({ label, value, sub, danger, icon, tone, bar, tint }: {
  label: string; value: ReactNode; sub?: ReactNode; danger?: boolean
  /** Icon in a tinted tile, and the colour of the tile and the bar. */
  icon?: ReactNode; tone?: string
  /** 0 to 100: fills a thin bar under the figure. */
  bar?: number
  /** Washes the whole card in the tone colour, to flag a bad figure. */
  tint?: boolean
}) {
  const style = tone ? ({ '--tone': tone } as React.CSSProperties) : undefined
  return (
    <div className={`card kpi${icon ? ' compact' : ''}${tint ? ' tinted' : ''}`} style={style}>
      {icon && <span className="kpi-icon-tile">{icon}</span>}
      <div className="kpi-text">
        <div className="label">{label}</div>
        <div className={`value${danger ? ' danger' : ''}`}>{value}</div>
        {sub != null && <div className="kpi-sub">{sub}</div>}
        {bar != null && <div className="kpi-bar"><div style={{ width: `${Math.max(0, Math.min(100, bar))}%` }} /></div>}
      </div>
    </div>
  )
}

/** Shows the load error, or an empty-data notice, above a screen's content. */
export function DataNotice({ data }: { data: Sections }) {
  if (data.error) return <div className="error-box" role="alert"><strong>Could not load data.</strong> {data.error.message}</div>
  if (!data.loading && data.sections.length === 0) {
    return <div className="state card"><h2>No pavement records</h2><p>Layer 10 returned nothing for {data.year ? `survey year ${data.year}` : 'this query'}.</p></div>
  }
  return null
}

export function GoTo({ links }: { links: { to: string; label: string; primary?: boolean }[] }) {
  return (
    <div className="card">
      <h3>Go to</h3>
      <div className="goto">
        {links.map((l) => <Link key={l.to} className={`btn${l.primary ? ' primary' : ''}`} to={l.to}>{l.label}</Link>)}
      </div>
    </div>
  )
}

export function CatPill({ cat, text }: { cat: Cat | null; text: string }) {
  return <span className={`cat cat-${cat ?? 'x'}`}>{text}</span>
}

export const Skeleton = ({ h = 120 }: { h?: number }) => <div className="skeleton" style={{ height: h }} />

/** A small (i) that explains a term on hover, focus or tap. */
export function InfoTip({ label, children }: { label: string; children: ReactNode }) {
  return (
    <span className="infotip" tabIndex={0} role="button" aria-label={label}>
      <span className="infotip-i" aria-hidden>i</span>
      <span className="infotip-box" role="tooltip">{children}</span>
    </span>
  )
}

/** Explains how a length-weighted average is worked out. Used wherever an average PCI or IRI is shown. */
export function WeightedTip() {
  return (
    <InfoTip label="What is a length-weighted average?">
      <strong>Length-weighted average</strong>
      <span className="tip-formula">Σ (value × section length) ÷ Σ section length</span>
      Each section counts in proportion to its length, so a long road section matters more than a short one.
      <span className="tip-ex">Example: a 9 km section with PCI 30 and a 1 km section with PCI 90 average (30×9 + 90×1) ÷ 10 = <b>36</b>, not 60.</span>
      Sections with no value are left out.
    </InfoTip>
  )
}

/** Explains how a road gets one status for cracking, rutting or potholes. */
export function DominantTip() {
  return (
    <InfoTip label="How is a road's cracking, rutting or potholes status worked out?">
      <strong>Status covering the most length</strong>
      These are recorded for each section as a word from the survey. The word is turned into a status:
      <span className="tip-formula">none, low, good → Good<br />medium, fair → Fair<br />high, poor, failed → Poor</span>
      The lengths of the sections in each status are added up, and the road takes the status with the largest total. If two statuses tie, the worse one is used.
      <span className="tip-ex">Example: 5 km Good, 3 km Fair and 2 km Poor make the road <b>Good</b> for that defect, even though 2 km are Poor. The length bar and the Poor list still show that 2 km.</span>
      Sections with no record are left out.
    </InfoTip>
  )
}
