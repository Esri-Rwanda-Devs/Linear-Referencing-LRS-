import { useMemo, useState } from 'react'
import { Permit } from '../../../auth/Access'
import { PERMISSIONS } from '../../../auth/permissions'
import { Link } from 'react-router-dom'
import { InfoTip } from '../../components/Common'
import { Icons } from '../../components/Icons'
import { SectionStrip } from '../../components/SectionStrip'
import { WORK_COLOURS, type Policy } from '../../config/pavement'
import { BASE_ID, defaultProject, newId, newItem, projectStore, runAlternative, type Alternative, type AlternativeRun, type Project, type WorksItem } from '../../lib/appraisal'
import { downloadCsv, fmt, range, rwfM } from '../../lib/format'
import { MEASURE_LABEL, wavg, type RoadSummary } from '../../lib/pavement'
import { compare, presentCost, type Works } from '../../lib/simulate'
import type { Traffic } from '../../lib/traffic'
import { PERIODS } from '../../components/FlowChart'
import { AlternativeCards, AlternativeSummary, MaintenanceTimeline, RoadFigures, TreatmentPlan } from './ProjectViews'
import { ConditionCurves, Pending, Stat } from './shared'

const WORKS: Works[] = ['reseal', 'overlay', 'rehab']
const COLOURS = ['var(--alt-1)', 'var(--alt-2)', 'var(--alt-3)', 'var(--seq-4)', 'var(--seq-1)']
const colourOf = (i: number) => (i === 0 ? 'var(--muted)' : COLOURS[(i - 1) % COLOURS.length])

interface Props {
  roads: RoadSummary[]
  road: RoadSummary
  onRoad: (id: string) => void
  policy: Policy
  traffic: Traffic
  years: number
  onYears: (n: number) => void
  discount: number
  onDiscount: (n: number) => void
}

/** Value for money of each alternative against the base case: condition bought per RWF million of present cost. */
function assess(runs: AlternativeRun[], rate: number) {
  const base = runs[0].run
  const rows = runs.map((a) => {
    const pv = presentCost(a.run, rate)
    const v = compare(a.run, base)
    const gain = v.gainPerCost == null ? 0 : v.gainPerCost * v.extraCost
    return { a, pv, pci: a.run.end.pci, value: a.id !== BASE_ID && pv > 0 ? gain / pv : null }
  })
  const ranked = rows.filter((r) => r.value != null).sort((x, y) => y.value! - x.value!)
  return { rows: rows.map((r) => ({ ...r, rank: r.value == null ? null : ranked.indexOf(r) + 1 })), best: ranked[0] ?? null }
}

export function ProjectTab({ roads, road, onRoad, policy, traffic, years, onYears, discount, onDiscount }: Props) {
  const saved = projectStore.use().roads[road.routeId]
  const fallback = useMemo(() => defaultProject(), [])
  const project: Project = saved ?? fallback
  const save = (next: Project) => projectStore.set((s) => ({ roads: { ...s.roads, [road.routeId]: next } }))

  const [screen, setScreen] = useState<'alternatives' | 'results'>('alternatives')
  const [editId, setEditId] = useState('alt2')
  const [editWorks, setEditWorks] = useState(false)
  const editing = project.alternatives.find((a) => a.id === editId) ?? project.alternatives[project.alternatives.length - 1]

  const sections = useMemo(() => road.sections.filter((s) => !project.excluded.includes(s.id)), [road, project.excluded])
  const runs = useMemo(() => project.alternatives.map((a) => runAlternative(a, sections, policy, years)), [project.alternatives, sections, policy, years])
  const aadt = wavg(sections, (s) => traffic.bySection.get(s.id)?.aadt ?? null)
  const first = new Date().getFullYear() + 1
  const last = first + years - 1
  const best = useMemo(() => assess(runs, discount).best?.a.id, [runs, discount])
  const yearList = Array.from({ length: years }, (_, i) => i + 1)

  const setAlt = (alt: Alternative) => save({ ...project, alternatives: project.alternatives.map((a) => (a.id === alt.id ? alt : a)) })
  const setItem = (item: WorksItem) => setAlt({ ...editing, items: editing.items.map((i) => (i.id === item.id ? item : i)) })
  const addAlternative = () => {
    // A copy of the one being edited, so that a single change can be tested against it.
    const id = newId()
    const copy = { id, name: `Alternative ${project.alternatives.length}`, items: editing.items.map((i) => ({ ...i, id: newId() })) }
    save({ ...project, alternatives: [...project.alternatives, copy] })
    setEditId(id)
    setEditWorks(true)
  }
  const removeAlternative = () => {
    save({ ...project, alternatives: project.alternatives.filter((a) => a.id !== editing.id) })
    setEditId(BASE_ID)
  }
  const describe = (a: Alternative) =>
    a.items.length === 0 ? 'Routine maintenance only'
      : a.items.map((i) => `${MEASURE_LABEL[i.work].replace(/ \(.*\)/, '')} ${i.mode === 'scheduled' ? `in ${first + i.year - 1}` : `when PCI ≤ ${i.trigger}`}`).join(' · ')
  const editRun = runs.find((r) => r.id === editing.id) ?? runs[0]

  return (
    <>
      <section className="card wide ap-bar">
        <label className="inline-field">Project road
          <select className="select" value={road.routeId} onChange={(e) => onRoad(e.target.value)}>
            {roads.map((r) => <option key={r.routeId} value={r.routeId}>{r.routeId} · {fmt(r.lengthKm, 1)} km</option>)}
          </select>
        </label>
        <span className="ap-cover">{first}–{last}</span>
        <div className="seg seg-sm" role="group" aria-label="Analysis period">
          {PERIODS.map((n) => <button key={n} className={years === n ? 'on' : ''} aria-pressed={years === n} onClick={() => onYears(n)}>{n} y</button>)}
        </div>
        <label className="inline-field">Discount rate %
          <input className="input ap-num" type="number" min={0} max={30} step={1} value={discount} onChange={(e) => { const v = parseFloat(e.target.value); if (Number.isFinite(v)) onDiscount(Math.max(0, Math.min(30, v))) }} />
        </label>
        <div className="seg" role="group" aria-label="Project screen">
          <button className={screen === 'alternatives' ? 'on' : ''} onClick={() => setScreen('alternatives')}>Alternatives</button>
          <button className={screen === 'results' ? 'on' : ''} onClick={() => setScreen('results')}>Results</button>
        </div>
      </section>

      {sections.length === 0 && <div className="state card wide"><h2>No sections in the project</h2><p>Tick at least one section below.</p></div>}

      {screen === 'alternatives' ? (
        <>
          <RoadFigures sections={sections} roadKm={road.lengthKm} aadt={aadt} loadingTraffic={traffic.loading} policy={policy} />

          <div className="wide ap-work">
            <div className="ap-main">
              <section className="card">
                <div className="card-head">
                  <h3 className="ap-title">Investment alternatives
                    <InfoTip label="What does best value mean?">Best value is the alternative that buys the most condition above the base case for each RWF of present cost. Open Results for the comparison.</InfoTip>
                  </h3>
                  <div className="head-actions">
                    {saved && <button className="btn sm" onClick={() => save(defaultProject())}>Reset this project</button>}
                    <button className="btn sm" aria-expanded={editWorks} onClick={() => setEditWorks((v) => !v)}>{editWorks ? 'Close editor' : 'Edit works'}</button>
                    <button className="btn sm" onClick={addAlternative}>Add alternative</button>
                    <button className="btn sm primary" onClick={() => setScreen('results')}>See results</button>
                  </div>
                </div>
                <AlternativeCards runs={runs} selected={editing.id} best={best} onSelect={setEditId} describe={describe} colour={colourOf} policy={policy} lastYear={last} />

                {editWorks && (
                  <div className="wk-editor">
                    <div className="wk-head">
                      {editing.id === BASE_ID ? <h3>Base case · do minimum, nothing to edit</h3> : (
                        <input className="input wk-name" aria-label="Alternative name" title="Rename this alternative" value={editing.name} onChange={(e) => setAlt({ ...editing, name: e.target.value })} />
                      )}
                      <span className="wk-chip" title="Carried out every year in every alternative. It is not costed and has no effect on condition in this model.">Routine maintenance every year</span>
                      <span className="grow" />
                      <span className="wk-source">Sample costs and effects · <Link to="/policy">edit</Link>
                        <InfoTip label="What is not modelled?">Unit costs and the PCI after works come from Policy and costs. Potholes, IRI, cracking and rutting effects are not modelled.</InfoTip>
                      </span>
                      {editing.id !== BASE_ID && (
                        <>
                          <button className="btn sm primary" onClick={() => setAlt({ ...editing, items: [...editing.items, newItem('reseal', 'scheduled', 1)] })}>+ Add works</button>
                          <button className="btn sm" onClick={removeAlternative}>Delete alternative</button>
                        </>
                      )}
                    </div>

                    {editing.id !== BASE_ID && (
                      <ul className="wk-list" aria-label="Works items in this alternative">
                        {editing.items.length === 0 && <li className="wk-empty">No works yet: this alternative does the same as the base case.</li>}
                        {editing.items.map((it) => (
                          <li key={it.id} className="wk-item" style={{ '--tone': WORK_COLOURS[it.work] } as React.CSSProperties}>
                            <select className="select wk-work" aria-label="Works item" value={it.work} onChange={(e) => setItem({ ...it, work: e.target.value as Works })}>{WORKS.map((w) => <option key={w} value={w}>{MEASURE_LABEL[w]}</option>)}</select>
                            <div className="seg seg-sm" role="group" aria-label="Type">
                              {(['scheduled', 'responsive'] as const).map((m) => (
                                <button key={m} className={it.mode === m ? 'on' : ''} aria-pressed={it.mode === m} title={m === 'scheduled' ? 'Done in a set year' : 'Done when the condition calls for it'} onClick={() => setItem({ ...it, mode: m })}>{m === 'scheduled' ? 'Scheduled' : 'Responsive'}</button>
                              ))}
                            </div>
                            {it.mode === 'scheduled' ? (
                              <label className="wk-when">in
                                <select className="select" aria-label="Year" value={Math.min(it.year, years)} onChange={(e) => setItem({ ...it, year: Number(e.target.value) })}>{yearList.map((y) => <option key={y} value={y}>{first + y - 1}</option>)}</select>
                              </label>
                            ) : (
                              <span className="wk-when">PCI ≤
                                <input className="input wk-num" type="number" aria-label="PCI trigger" min={0} max={100} value={it.trigger} onChange={(e) => setItem({ ...it, trigger: Math.max(0, Math.min(100, Number(e.target.value) || 0)) })} />
                                gap
                                <input className="input wk-num" type="number" aria-label="Years between works" title="At least this many years since the last works" min={1} max={20} value={it.gap} onChange={(e) => setItem({ ...it, gap: Math.max(1, Math.min(20, Number(e.target.value) || 1)) })} />
                                years
                              </span>
                            )}
                            <span className="grow" />
                            {(() => {
                              const on = [...(editRun.fired.get(it.id) ?? [])].map((y) => first + y - 1)
                              if (on.length === 0) return <span className="wk-chip warn">Not carried out in this period</span>
                              return it.mode === 'responsive' ? <span className="wk-chip" title="Years in which at least one section reaches the trigger">Done in {on.join(', ')}</span> : null
                            })()}
                            <span className="wk-chip" title="Unit cost per kilometre, and the PCI after the works">RWF {fmt(policy.rate[it.work])} M/km · PCI → {policy.after[it.work]}</span>
                            <button className="wk-remove" aria-label={`Remove ${MEASURE_LABEL[it.work]}`} title="Remove" onClick={() => setAlt({ ...editing, items: editing.items.filter((x) => x.id !== it.id) })}>×</button>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                )}
              </section>

              <TreatmentPlan road={road} sections={sections} run={editRun.run} policy={policy} first={first} lastYear={last} name={editRun.name} />

              <section className="card">
                <h3>Road condition along the road</h3>
                <SectionStrip sections={road.sections} excluded={project.excluded} onExclude={(excluded) => save({ ...project, excluded })}
                  policy={policy} alternative={editing} years={years} first={first} />
              </section>
            </div>

            <aside className="ap-side" aria-label="Selected alternative">
              <AlternativeSummary run={editRun.run} name={editRun.name} sections={sections.length} presentValue={presentCost(editRun.run, discount)} discount={discount} />
              <MaintenanceTimeline run={editRun.run} first={first} lastYear={last} />
            </aside>
          </div>
        </>
      ) : (
        <Results road={road} runs={runs} sections={sections.length} policy={policy} years={years} discount={discount} first={first} describe={describe}
          rerun={(p, y) => project.alternatives.map((a) => runAlternative(a, sections, p, y))} />
      )}
    </>
  )
}

function Results({ road, runs, sections, policy, years, discount, first, describe, rerun }: {
  road: RoadSummary; runs: AlternativeRun[]; sections: number; policy: Policy; years: number; discount: number; first: number
  describe: (a: Alternative) => string
  rerun: (p: Policy, years: number) => AlternativeRun[]
}) {
  const [detail, setDetail] = useState<'costs' | 'sections' | 'works' | 'emissions'>('costs')
  const { rows, best } = assess(runs, discount)
  const [pick, setPick] = useState<string | null>(null)
  const shown = runs.find((r) => r.id === pick) ?? (best?.a as AlternativeRun | undefined) ?? runs[0]

  const scale = (k: number): Policy => ({ ...policy, loss: { asphalt: policy.loss.asphalt * k, dressing: policy.loss.dressing * k } })
  const dearer: Policy = { ...policy, rate: { reseal: policy.rate.reseal * 1.2, overlay: policy.rate.overlay * 1.2, rehab: policy.rate.rehab * 1.2 } }
  const tests = [
    { name: 'Deterioration −20%', result: assess(rerun(scale(0.8), years), discount) },
    { name: 'Deterioration +20%', result: assess(rerun(scale(1.2), years), discount) },
    { name: 'Works cost +20%', result: assess(rerun(dearer, years), discount) },
    { name: 'Discount rate 8%', result: assess(runs, 8) },
    { name: 'Discount rate 15%', result: assess(runs, 15) },
  ]
  const stable = best != null && tests.every((t) => t.result.best?.a.id === best.a.id)
  const colour = (id: string) => colourOf(runs.findIndex((r) => r.id === id))

  const exportReport = () =>
    downloadCsv(`project-${road.routeId}-${years}-years.csv`,
      ['Road', 'Alternative', 'Year', 'Average PCI', 'Poor km', 'Spent RWF M', 'Works', 'Km treated'],
      runs.flatMap((a) => a.run.years.map((y) => [road.routeId, a.name, y.year === 0 ? 'Today' : first + y.year - 1, y.pci?.toFixed(1), y.poorKm.toFixed(2), y.cost.toFixed(1), y.projects, y.km.toFixed(2)])))

  return (
    <>
      <section className="wide ap-stats">
        <Stat strong label="Preferred alternative" value={best?.a.name ?? 'None'} sub={best ? `Best condition per RWF of ${rows.length - 1} options` : 'No alternative spends anything'} />
        <Stat label="NPV vs base case" value={<Pending>Needs road user cost savings, which need a vehicle operating cost model</Pending>} sub={`Present value, ${discount}%`} />
        <Stat label="Economic IRR" value={<Pending>Needs road user cost savings</Pending>} sub="Needs road user costs" />
        <Stat label="Condition per RWF M" value={best ? fmt(best.value, 2) : '—'} sub="Stands in for NPV / agency cost" />
      </section>

      <section className="card wide">
        <div className="card-head"><h3>Condition over the analysis period</h3><span className="muted-note" style={{ margin: 0 }}>{sections} sections · indicative, sample rates</span></div>
        <ConditionCurves lines={runs.map((a, i) => ({ key: a.id, label: a.name, colour: colourOf(i), dashed: i === 0, strong: a.id === shown.id, run: a.run }))} />
      </section>

      <section className="card table-card">
        <div className="card-head">
          <h3>Economic comparison vs base case</h3>
          <Permit permission={PERMISSIONS.pmsExport}>
            <button className="btn sm primary map-btn" onClick={exportReport}>{Icons.download}Export report</button>
          </Permit>
        </div>
        <div className="table-scroll">
          <table className="data">
            <thead><tr><th>Alternative</th><th className="num">Agency cost, present value (RWF M)</th><th>Road user cost saving</th><th>NPV</th><th>EIRR</th><th className="num">PCI in {first + years - 1}</th><th className="num">Condition per RWF M</th><th className="num">Rank</th></tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.a.id} className={shown.id === r.a.id ? 'sel' : ''} onClick={() => setPick(r.a.id)}>
                  <td><button className="alt-pick" aria-pressed={shown.id === r.a.id} title={describe(r.a)}><span className="dot" style={{ background: colour(r.a.id) }} />{r.a.name}</button></td>
                  <td className="num">{fmt(r.pv, 1)}</td>
                  <td><Pending>Needs a vehicle operating cost model</Pending></td>
                  <td><Pending>Needs road user cost savings</Pending></td>
                  <td><Pending>Needs road user cost savings</Pending></td>
                  <td className="num">{fmt(r.pci, 1)}</td>
                  <td className="num">{r.value == null ? '—' : fmt(r.value, 2)}</td>
                  <td className="num">{r.rank ?? '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="muted-note">Condition per RWF M is the PCI points above the base case, times length, added over the years, divided by the present value of the works. It is not a benefit-cost ratio.</p>
      </section>

      <section className="card table-card">
        <h3>Sensitivity{best ? ` · ${best.a.name}` : ''}</h3>
        <p className="muted-note">Condition per RWF M after changing one input at a time. {best && (stable ? `${best.a.name} stays preferred in every test.` : 'The preferred alternative changes in at least one test.')}</p>
        <div className="table-scroll">
          <table className="data">
            <thead><tr><th>Test</th><th className="num">{best?.a.name ?? 'Preferred'}</th><th>Preferred in this test</th></tr></thead>
            <tbody>
              {tests.map((t) => (
                <tr key={t.name} style={{ cursor: 'default' }}>
                  <td>{t.name}</td>
                  <td className="num">{fmt(t.result.rows.find((r) => r.a.id === best?.a.id)?.value, 2)}</td>
                  <td>{t.result.best?.a.name ?? '—'}</td>
                </tr>
              ))}
              <tr style={{ cursor: 'default' }}><td>Traffic −20%</td><td className="num"><Pending>Traffic only affects road user costs, which are not modelled</Pending></td><td>—</td></tr>
            </tbody>
          </table>
        </div>
      </section>

      <section className="card table-card">
        <div className="card-head">
          <div className="seg seg-sm" role="group" aria-label="Detail">
            {([['costs', 'Annual cost streams'], ['sections', 'Condition by section'], ['works', 'Works programme by year'], ['emissions', 'Emissions']] as const).map(([k, l]) =>
              <button key={k} className={detail === k ? 'on' : ''} onClick={() => setDetail(k)}>{l}</button>)}
          </div>
          {detail === 'works' && <span className="muted-note" style={{ margin: 0 }}>{shown.name}: select another in the comparison table</span>}
        </div>
        {detail === 'emissions' ? <div className="info-box">Emissions are not modelled. They need vehicle fleet data and emission factors.</div> : (
          <div className="table-scroll tall">
            {detail === 'costs' && (
              <table className="data">
                <thead><tr><th>Year</th>{runs.map((a) => <th key={a.id} className="num">{a.name} (RWF M)</th>)}</tr></thead>
                <tbody>
                  {runs[0].run.years.slice(1).map((y, i) => <tr key={y.year} style={{ cursor: 'default' }}><td>{first + i}</td>{runs.map((a) => <td key={a.id} className="num">{a.run.years[i + 1].cost ? fmt(a.run.years[i + 1].cost, 1) : '—'}</td>)}</tr>)}
                  <tr style={{ cursor: 'default' }}><td><strong>Total</strong></td>{runs.map((a) => <td key={a.id} className="num"><strong>{rwfM(a.run.cost)}</strong></td>)}</tr>
                </tbody>
              </table>
            )}
            {detail === 'sections' && (
              <table className="data">
                <thead><tr><th>Section</th><th className="num">PCI today</th>{runs.map((a) => <th key={a.id} className="num">{a.name}, {first + years - 1}</th>)}</tr></thead>
                <tbody>
                  {road.sections.filter((s) => runs[0].run.sections.some((x) => x.id === s.id)).map((s) => (
                    <tr key={s.id} style={{ cursor: 'default' }}><td className="mono">{range(s.from, s.to)}</td><td className="num">{fmt(s.pci)}</td>
                      {runs.map((a) => <td key={a.id} className="num">{fmt(a.run.sections.find((x) => x.id === s.id)?.pci)}</td>)}</tr>
                  ))}
                </tbody>
              </table>
            )}
            {detail === 'works' && (
              <table className="data">
                <thead><tr><th>Year</th><th>Section</th><th>Works</th><th className="num">Cost (RWF M)</th></tr></thead>
                <tbody>
                  {shown.run.years.flatMap((y) => y.works.map((w) => <tr key={`${y.year}-${w.section.id}`} style={{ cursor: 'default' }}><td>{first + y.year - 1}</td><td className="mono">{range(w.section.from, w.section.to)}</td><td>{MEASURE_LABEL[w.measure]}</td><td className="num">{fmt(w.cost, 1)}</td></tr>))}
                  {shown.run.cost === 0 && <tr><td colSpan={4} className="placeholder">No works in this alternative.</td></tr>}
                </tbody>
              </table>
            )}
          </div>
        )}
      </section>
    </>
  )
}
