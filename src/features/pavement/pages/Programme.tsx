import { useMemo, useState } from 'react'
import { DataNotice, PageHead, YearSelect } from '../components/Common'
import { FlowChart } from '../components/FlowChart'
import { byRoad, needsFor, totalKm, type Section } from '../lib/pavement'
import { usePolicy } from '../lib/policy'
import { compare, noWorks, simulate } from '../lib/simulate'
import { useTraffic } from '../lib/traffic'
import { useNetwork, useSections } from '../lib/useSections'
import { projectStore, defaultProject } from '../lib/appraisal'
import { rwfM } from '../lib/format'
import { NetworkTab } from './programme/NetworkTab'
import { ProgrammeTab } from './programme/ProgrammeTab'
import { ProjectTab } from './programme/ProjectTab'
import { budgetLevels, viewStore, type BudgetState, type Tab } from './programme/shared'
import { StrategyTab } from './programme/StrategyTab'

const TABS: { key: Tab; label: string; sub: string }[] = [
  { key: 'network', label: 'Road network', sub: 'Sections and traffic' },
  { key: 'project', label: 'Projects', sub: 'One road, alternatives' },
  { key: 'programme', label: 'Programmes', sub: 'Rank under budget' },
  { key: 'strategy', label: 'Strategies', sub: 'Network, multi-year' },
]

export function Programme() {
  const data = useSections()
  const net = useNetwork()
  const policy = usePolicy()
  const traffic = useTraffic(data.sections)
  const { tab, years, discount } = viewStore.use()
  const setTab = (t: Tab) => viewStore.set((s) => ({ ...s, tab: t }))
  const setYears = (n: number) => viewStore.set((s) => ({ ...s, years: n }))
  const setDiscount = (n: number) => viewStore.set((s) => ({ ...s, discount: n }))
  const [budgetPick, setBudget] = useState<number | null>(null)
  const [poorFirst, setPoorFirst] = useState(false)
  const [roadId, setRoadId] = useState<string | null>(null)
  const [showFlow, setShowFlow] = useState(false)

  const needs = useMemo(() => needsFor(data.sections, policy), [data.sections, policy])
  const totalNeed = needs.reduce((t, n) => t + n.cost, 0)
  // Until a figure is chosen the budget is a tenth of the works needed today.
  const budget = budgetPick ?? budgetLevels(totalNeed)[1].budget
  const budgetState: BudgetState = { budget, totalNeed, setBudget, poorFirst, setPoorFirst }

  // The project opens on the road whose works would cost the most.
  const roads = useMemo(() => byRoad(data.sections.filter((s) => s.pci != null)), [data.sections])
  const dearest = useMemo(() => {
    const cost = new Map<string, number>()
    for (const n of needs) cost.set(n.section.routeId, (cost.get(n.section.routeId) ?? 0) + n.cost)
    return [...cost.entries()].sort((a, b) => b[1] - a[1])[0]?.[0]
  }, [needs])
  const road = roads.find((r) => r.routeId === roadId) ?? roads.find((r) => r.routeId === dearest) ?? roads[0]

  const addToProject = (s: Section) => {
    setRoadId(s.routeId)
    // Make sure the picked section is part of that road's project.
    projectStore.set((st) => {
      const p = st.roads[s.routeId] ?? defaultProject()
      return { roads: { ...st.roads, [s.routeId]: { ...p, excluded: p.excluded.filter((id) => id !== s.id) } } }
    })
    setTab('project')
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  const assessedKm = totalKm(data.sections.filter((s) => s.pci != null))

  return (
    <main className="page">
      <PageHead crumb="Programme" title="Road investment appraisal">
        <YearSelect data={data} />
        <button className="btn" aria-expanded={showFlow} onClick={() => setShowFlow((v) => !v)}>{showFlow ? 'Hide framework' : 'Show framework'}</button>
      </PageHead>
      <DataNotice data={data} />

      <div className="ap-tabs" role="tablist" aria-label="Appraisal">
        {TABS.map((t) => (
          <button key={t.key} role="tab" aria-selected={tab === t.key} className={tab === t.key ? 'on' : ''} onClick={() => setTab(t.key)}>
            <strong>{t.label}</strong><span>{t.sub}</span>
          </button>
        ))}
      </div>

      {showFlow && <Framework />}

      {!data.loading && assessedKm === 0 ? <div className="state card"><h2>Nothing to analyse</h2><p>No section in this survey year has a PCI value.</p></div> : (
        <div className="cap-grid">
          {tab === 'network' && <NetworkTab sections={data.sections} network={net.data ?? []} traffic={traffic} year={data.year} onAddToProject={addToProject} />}
          {tab === 'project' && road && <ProjectTab roads={roads} road={road} onRoad={setRoadId} policy={policy} traffic={traffic} years={years} onYears={setYears} discount={discount} onDiscount={setDiscount} />}
          {tab === 'programme' && <ProgrammeTab needs={needs} traffic={traffic} year={data.year} state={budgetState} />}
          {tab === 'strategy' && <StrategyTab sections={data.sections} policy={policy} year={data.year} years={years} onYears={setYears} state={budgetState} />}
        </div>
      )}
    </main>
  )

  /** The analysis framework, on request: what feeds the calculations and what is still missing. */
  function Framework() {
    const base = simulate(data.sections, policy, { years, rule: noWorks })
    const run = simulate(data.sections, policy, { years, budget, poorFirst })
    const km = totalKm(data.sections)
    const share = (list: Section[]) => (km ? Math.round((totalKm(list) / km) * 100) : 0)
    return (
      <FlowChart
        network={{ sections: data.sections.length, km, iriShare: share(data.sections.filter((s) => s.iri != null)) }}
        traffic={{ loading: traffic.loading, share: share(data.sections.filter((s) => traffic.bySection.has(s.id))) }}
        policy={policy} years={years} onYears={setYears} run={run} runLabel={`Network · ${rwfM(budget)} a year`} versus={compare(run, base)}
        view={tab === 'network' ? 'project' : tab} onView={setTab}
      />
    )
  }
}
