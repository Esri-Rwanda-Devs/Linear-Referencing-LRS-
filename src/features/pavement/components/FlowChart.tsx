import { Link } from 'react-router-dom'
import type { Policy } from '../config/pavement'
import { fmt, rwfM } from '../lib/format'
import type { compare, Run } from '../lib/simulate'

export type AnalysisView = 'project' | 'programme' | 'strategy'

export const PERIODS = [5, 10, 15, 20]

const VIEWS: { key: AnalysisView; title: string; sub: string }[] = [
  { key: 'project', title: 'Project analysis', sub: 'One road, alternatives' },
  { key: 'programme', title: 'Programme analysis', sub: 'Rank under budget' },
  { key: 'strategy', title: 'Strategy analysis', sub: 'Network, multi-year' },
]

type Status = 'live' | 'sample' | 'off'
const STATUS_TEXT: Record<Status, string> = { live: 'Live data', sample: 'Sample values', off: 'Not connected' }

function Box({ kind, title, sub, value, note, status, to }: {
  kind: 'input' | 'model'; title: string; sub: string; value: string; note?: string; status: Status; to?: string
}) {
  const body = (
    <>
      <span className="flow-name"><span className="flow-title">{title}</span><span className="flow-sub">{sub}</span></span>
      <strong className="flow-value">{value}</strong>
      {note && <span className="flow-note">{note}</span>}
      <span className={`flow-status ${status}`}>{kind === 'model' && status === 'off' ? 'Not modelled' : STATUS_TEXT[status]}</span>
    </>
  )
  const cls = `flow-box ${kind}${status === 'off' ? ' off' : ''}`
  return to ? <Link className={`${cls} link`} to={to} title="Open Policy and costs">{body}</Link> : <div className={cls}>{body}</div>
}

interface Props {
  network: { sections: number; km: number; iriShare: number }
  /** Share of the network length with a traffic record. */
  traffic: { loading: boolean; share: number }
  policy: Policy
  years: number
  onYears: (n: number) => void
  /** The run the model and evaluation boxes report, and what it is. */
  run: Run
  runLabel: string
  versus: ReturnType<typeof compare>
  view: AnalysisView
  onView: (v: AnalysisView) => void
}

/**
 * The analysis framework drawn as the page's header: inputs feed the annual simulation loop, whose
 * results are compared with the base case and then read in one of three analyses (picked at the bottom).
 */
export function FlowChart({ network, traffic, policy, years, onYears, run, runLabel, versus, view, onView }: Props) {
  const start = run.years[0].pci
  const signed = (v: number | null, d = 1) => (v == null ? '—' : `${v >= 0 ? '+' : '−'}${fmt(Math.abs(v), d)}`)
  return (
    <section className="card flow" aria-label="Analysis framework">
      <div className="flow-row inputs">
        <Box kind="input" title="Road network" sub="Sections, PCI, IRI" status="live"
          value={`${fmt(network.sections)} sections · ${fmt(network.km, 1)} km`} note={`IRI recorded on ${network.iriShare}% of length`} />
        <Box kind="input" title="Vehicle fleet" sub="Vehicles, traffic" status={traffic.share > 0 ? 'live' : 'off'}
          value={traffic.loading ? '…' : traffic.share > 0 ? `Traffic on ${traffic.share}% of length` : 'No traffic matched'} note="Vehicle operating costs are not set" />
        <Box kind="input" title="Works standards" sub="Triggers, costs" status="sample" to="/policy"
          value={`RWF ${fmt(policy.rate.reseal)} / ${fmt(policy.rate.overlay)} / ${fmt(policy.rate.rehab)} M per km`} note="Reseal, overlay, rehabilitation" />
        <Box kind="input" title="Configuration" sub="Deterioration" status="sample" to="/policy"
          value={`PCI −${policy.loss.asphalt} / −${policy.loss.dressing} a year`} note="Asphalt, dressing. No K factors or climate" />
      </div>

      <div className="flow-loop">
        <div className="flow-heading"><strong>Annual simulation loop</strong><span>Per section, per year · {runLabel}</span></div>
        <div className="flow-row models">
          <Box kind="model" title="RD model" sub="Condition" status="sample"
            value={`PCI ${fmt(start, 1)} → ${fmt(run.end.pci, 1)}`} note={`${fmt(run.end.poorKm, 1)} km Poor after ${years} years`} />
          <Box kind="model" title="WE model" sub="Works, costs" status="sample"
            value={rwfM(run.cost)} note={`${fmt(run.projects)} works · ${fmt(run.km, 1)} km treated`} />
          <Box kind="model" title="RUE model" sub="VOC, time, crashes" status="off" value="—" note="Needs the vehicle fleet and cost factors" />
          <Box kind="model" title="SEE model" sub="Emissions, energy" status="off" value="—" note="Needs emission and energy factors" />
        </div>
        <div className="flow-repeat">
          <span>↻ repeat for every year of the analysis period</span>
          <span className="seg seg-sm" role="group" aria-label="Analysis period">
            {PERIODS.map((n) => <button key={n} className={years === n ? 'on' : ''} aria-pressed={years === n} onClick={() => onYears(n)}>{n} years</button>)}
          </span>
        </div>
      </div>

      <div className="flow-eval">
        <div className="flow-heading"><strong>Economic evaluation</strong><span>Against the base case: routine maintenance only</span></div>
        <dl>
          <div><dt>Average PCI in year {years}</dt><dd>{signed(versus.pci)}</dd></div>
          <div><dt>Poor length avoided</dt><dd>{fmt(versus.poorAvoidedKm, 1)} km</dd></div>
          <div><dt>Extra spending</dt><dd>{rwfM(versus.extraCost)}</dd></div>
          <div className="off"><dt>NPV, IRR, BCR</dt><dd>Need road user costs</dd></div>
        </dl>
      </div>

      <div className="flow-row views" role="tablist" aria-label="Analysis">
        {VIEWS.map((v) => (
          <button key={v.key} role="tab" aria-selected={view === v.key} className={`flow-box view${view === v.key ? ' on' : ''}`} onClick={() => onView(v.key)}>
            <span className="flow-title">{v.title}</span>
            <span className="flow-sub">{v.sub}</span>
          </button>
        ))}
      </div>
    </section>
  )
}
