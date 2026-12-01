import { useMemo, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { AssessmentDrawer } from '../components/AssessmentDrawer'
import { Autocomplete, type AutoOption } from '../components/Autocomplete'
import { DataNotice, PageHead } from '../components/Common'
import { Icons } from '../components/Icons'
import { NetworkOverview } from '../components/NetworkOverview'
import { RoadProfile } from '../components/RoadProfile'
import { SectionMap } from '../components/SectionMap'
import { CAT, CAT_COLOURS, CAT_NAMES, CAT_SHORT, isPoor, NO_DATA_COLOUR, PCI_CATS } from '../config/pavement'
import { downloadCsv, fmt, range, shares } from '../lib/format'
import {
  byRoad, catOf, distribution, roadClass, colourOfCat, INDICATORS, legendFor, MEASURE_LABEL, measureFor, nameOfCat, catsFor, averagePciClass, sectionPciCat, surfaceOf, remainingLife,
  totalKm, wavg, type Indicator, type RoadSummary, type Section,
} from '../lib/pavement'
import { usePolicy } from '../lib/policy'
import { useNetwork, useSections } from '../lib/useSections'

export function ConditionMap() {
  const data = useSections()
  const net = useNetwork()
  const policy = usePolicy()
  // A link from the Condition summary can name a road and a metric to open straight away.
  const [params] = useSearchParams()
  const linkInd = params.get('ind')
  const [ind, setInd] = useState<Indicator>(INDICATORS.some((i) => i.key === linkInd) ? (linkInd as Indicator) : 'pci')
  const [routeId, setRouteId] = useState<string | null>(null)
  const [selId, setSelId] = useState<number | null>(null)
  const [showNames, setShowNames] = useState(true)
  const [search, setSearch] = useState(params.get('road') ?? '')
  const [hoverId, setHoverId] = useState<number | null>(null)
  const [assessing, setAssessing] = useState(false)
  const [tab, setTab] = useState<'all' | 'poor' | 'fair'>('all')

  // Choosing a road (its exact route id or name) filters everything on the page to that road alone.
  // Half-typed text only drives the suggestions, so NR1 never drags in NR11.
  const activeRoute = useMemo(() => {
    const q = search.trim().toLowerCase()
    if (!q) return null
    return data.sections.find((s) => s.routeId.toLowerCase() === q || s.routeName.toLowerCase() === q)?.routeId ?? null
  }, [data.sections, search])
  const secs = useMemo(() => (activeRoute ? data.sections.filter((s) => s.routeId === activeRoute) : data.sections), [data.sections, activeRoute])
  const network = useMemo(() => (activeRoute ? (net.data ?? []).filter((r) => r.routeId === activeRoute) : (net.data ?? [])), [net.data, activeRoute])
  const roads = useMemo(() => byRoad(secs), [secs])
  const roadOptions = useMemo<AutoOption[]>(
    () => byRoad(data.sections).map((r) => ({
      value: r.routeId,
      label: r.routeName && r.routeName !== r.routeId ? `${r.routeId} · ${r.routeName}` : r.routeId,
      hint: `${r.sections.length} section${r.sections.length === 1 ? '' : 's'}`,
    })),
    [data.sections],
  )

  const allKm = totalKm(secs)

  // The summary card opens for the road picked in the search box, the roads list or on the map.
  const openRoute = routeId ?? activeRoute
  const openRoad = openRoute ? byRoad(data.sections).find((r) => r.routeId === openRoute) ?? null : null
  const chooseRoad = (id: string | null) => { setRouteId(id); setSelId(null) }
  const chooseSection = (s: Section | null) => { setSelId(s?.id ?? null); if (s) setRouteId(s.routeId) }

  // Sections of the open road for the indicator the map is coloured by: all of them, the Poor ones
  // (worst first: lowest PCI, highest IRI, most severe distress) and the Fair ones.
  const lists = useMemo(() => {
    const secList = openRoad?.sections ?? []
    const severity = (sec: Section): number => {
      if (ind === 'pci') return sec.pci == null ? -1 : 100 - sec.pci
      if (ind === 'iri') return sec.iri ?? -1
      return sec.lengthKm
    }
    // Class first: a paved and an unpaved section with the same PCI can be in different classes.
    const worse = (x: Section, y: Section) => (catOf(y, ind, policy) ?? 0) - (catOf(x, ind, policy) ?? 0) || severity(y) - severity(x)
    const poor = secList.filter((x) => isPoor(catOf(x, ind, policy))).sort(worse)
    const fair = secList.filter((x) => catOf(x, ind, policy) === CAT.fair).sort(worse)
    return { all: secList, poor, fair }
  }, [openRoad, ind, policy])
  const shownSections = lists[tab]

  const valueText = (s: Section) =>
    ind === 'pci' ? fmt(s.pci) : ind === 'iri' ? fmt(s.iri, 1) : (s.distress[ind] ?? '—')
  const tip = (s: Section) => `${s.routeId} · ${range(s.from, s.to)} · ${INDICATORS.find((i) => i.key === ind)!.short} ${valueText(s)}`

  const exportSheet = () =>
    downloadCsv(`condition-map-${data.year ?? 'all'}.csv`,
      ['Route', 'From', 'To', 'Length km', 'Survey year', 'Paved or unpaved', 'PCI', 'PCI class', 'IRI', 'Cracking', 'Rutting', 'Potholes'],
      [...secs].map((s) => [s.routeId, s.from, s.to, s.lengthKm, s.surveyYear, surfaceOf(s), s.pci, nameOfCat(sectionPciCat(s, policy)), s.iri, s.distress.cracking, s.distress.rutting, s.distress.potholes]))

  return (
    <main className="page">
      <PageHead crumb="Condition map" title="Paved network condition">
        <div style={{ minWidth: 260 }}>
          <Autocomplete compact label="Road selection" placeholder="Select road (route or name)" value={search} onChange={(v) => { setSearch(v); setRouteId(null); setSelId(null) }} options={roadOptions} />
        </div>
        <button className="btn" onClick={exportSheet} disabled={secs.length === 0}>Export map sheet</button>
      </PageHead>
      <DataNotice data={data} />
      {net.error && <div className="error-box" role="alert"><strong>Road network (layer 1) could not be loaded, so route labels are hidden.</strong> {(net.error as Error).message}</div>}

      <NetworkOverview sections={secs} roads={roads.length} loading={data.loading} />

      <div className="map-grid">
        <aside className="side">
          <RoadCard
            road={openRoad ?? { routeId: 'All roads', routeName: 'All roads', category: 'Entire network', lengthKm: allKm, sections: secs }}
            ind={ind}
            onPick={setInd}
            onClose={openRoad ? () => { chooseRoad(null); setSearch('') } : undefined}
          />
        </aside>

        <section className="card map-card">
          <div className="map-toolbar">
            <div className="seg" role="group" aria-label="Colour the map by">
              {INDICATORS.map((i) => (
                <button key={i.key} className={ind === i.key ? 'on' : ''} aria-pressed={ind === i.key} onClick={() => setInd(i.key)}>{i.label}</button>
              ))}
            </div>
            <span className="grow" />
            <label className="inline-field">Road names
              <button className={`switch${showNames ? ' on' : ''}`} role="switch" aria-checked={showNames} aria-label="Road names" onClick={() => setShowNames((v) => !v)} />
            </label>
            {(routeId || selId) && <button className="btn sm" onClick={() => { chooseRoad(null); setSearch("") }}>Show all roads</button>}
          </div>
          {data.loading ? (
            <div className="map-wrap"><div className="skeleton" style={{ position: 'absolute', inset: 0, borderRadius: 0 }} /></div>
          ) : (
            <SectionMap
              network={network}
              sections={secs}
              colourOf={(s) => colourOfCat(catOf(s, ind, policy))}
              tipOf={tip}
              selectedId={selId}
              focusRoute={routeId}
              onSelect={chooseSection}
              showNames={showNames}
              hoverId={hoverId}
              onHover={setHoverId}
              renderPopup={(sec) => <SectionPopup s={sec} onClose={() => chooseSection(null)} onAssess={() => setAssessing(true)} />}
            />
          )}
          <div className="legend">
            <strong style={{ color: 'var(--text)' }}>{INDICATORS.find((i) => i.key === ind)!.label}</strong>
            {legendFor(ind, policy, secs).map((l) => <span key={l.cat}><i style={{ background: colourOfCat(l.cat) }} />{l.label}</span>)}
            <span><i style={{ background: colourOfCat(null) }} />No survey</span>
          </div>
          {openRoad && ind === 'iri' && (
            <RoadProfile routeId={openRoad.routeId} sections={openRoad.sections} policy={policy} selectedId={selId} onSelect={chooseSection} hoverId={hoverId} onHover={setHoverId} />
          )}
        </section>

        <aside className="side">
          <div className="card">
            {openRoad ? (
              <>
                <div className="detail-head"><h3 className="mono">{openRoad.routeId}</h3><span className="muted-note" style={{ margin: 0 }}>{openRoad.category} · {fmt(openRoad.lengthKm, 1)} km</span></div>
                <div className="sec-tabs" role="tablist" aria-label="Sections to list">
                  {([['all', 'All', lists.all.length], ['poor', 'Worst', lists.poor.length], ['fair', 'Fair', lists.fair.length]] as const).map(([k, label, n]) => (
                    <button key={k} role="tab" aria-selected={tab === k} className={`${tab === k ? 'on' : ''} t-${k}`} onClick={() => setTab(k)}>{label}<span>{n}</span></button>
                  ))}
                </div>
                <p className="muted-note" style={{ margin: '0 0 6px' }}>{tab === 'poor' ? `${ind === 'pci' ? 'Poor and Very Poor' : 'Poor'} sections by ${INDICATORS.find((i) => i.key === ind)!.short}, worst first.` : tab === 'fair' ? `Fair sections by ${INDICATORS.find((i) => i.key === ind)!.short}.` : 'In road order.'}</p>
                <ol className="rank">
                  {shownSections.length === 0 && <li className="placeholder">No {tab === 'poor' ? (ind === 'pci' ? 'Poor or Very Poor' : 'Poor') : 'Fair'} sections on this road.</li>}
                  {shownSections.map((s) => (
                    <li key={s.id}>
                      <button className={selId === s.id ? 'sel' : ''} onClick={() => chooseSection(s)}>
                        <span className="swatch" style={{ background: colourOfCat(catOf(s, ind, policy)) }} />
                        <span className="name mono">{range(s.from, s.to)}</span>
                        <span>{valueText(s)}</span>
                        <span />
                      </button>
                    </li>
                  ))}
                </ol>
              </>
            ) : <div className="placeholder">Search for a road above, or click a road on the map, to see its sections.</div>}
          </div>


        </aside>
      </div>
      {assessing && selId != null && (() => {
        const current = data.sections.find((x) => x.id === selId)
        if (!current) return null
        const siblings = byRoad(data.sections.filter((x) => x.routeId === current.routeId))[0]?.sections ?? [current]
        return <AssessmentDrawer section={current} siblings={siblings} onSelect={chooseSection} onClose={() => setAssessing(false)} />
      })()}
    </main>
  )
}

function SectionPopup({ s, onClose, onAssess }: { s: Section; onClose: () => void; onAssess: () => void }) {
  const policy = usePolicy()
  const m = measureFor(s, policy)
  const life = remainingLife(s, policy)
  const overall = catOf(s, 'pci', policy)
  const rows = ([
    ['pci', 'PCI', fmt(s.pci)],
    ['iri', 'IRI m/km', fmt(s.iri, 1)],
    ['cracking', 'Cracking', s.distress.cracking ?? '—'],
    ['potholes', 'Potholes', s.distress.potholes ?? '—'],
    ['rutting', 'Rutting', s.distress.rutting ?? '—'],
  ] as const).map(([key, l, v]) => ({ l, v, c: catOf(s, key, policy), cats: catsFor(key) }))
  return (
    <>
      <div className="pop-head">
        <span className="pop-mark" style={{ background: colourOfCat(overall) }} />
        <div>
          <strong className="mono">{s.routeId}</strong>
          <span className="pop-range mono">{range(s.from, s.to)} · {fmt(s.lengthKm, 2)} km</span>
        </div>
        <button className="fp-btn" aria-label="Close section details" onClick={onClose}>×</button>
      </div>
      {/* Each metric is a strip of the five classes with its own one filled. IRI and distresses have no Excellent or Very Poor step. */}
      <div className="pop-table" role="table" aria-label="Condition of this section">
        <div className="pop-row pop-cols" role="row">
          <span role="columnheader">Metric</span>
          <span className="pop-strip">{CAT_SHORT.map((n, i) => <span key={n} role="columnheader" title={CAT_NAMES[i]}>{n}</span>)}</span>
          <span role="columnheader">Value</span>
        </div>
        {rows.map((r) => (
          <div key={r.l} className="pop-row" role="row">
            <span role="cell">{r.l}</span>
            <span className="pop-strip" role="cell" aria-label={nameOfCat(r.c)} title={nameOfCat(r.c)}>
              {PCI_CATS.map((step) => <i key={step} className={r.cats.includes(step) ? '' : 'na'} style={r.c === step ? { background: colourOfCat(r.c) } : undefined} />)}
            </span>
            <strong role="cell">{r.v}</strong>
          </div>
        ))}
      </div>
      <div className="pop-measure">
        <strong>{m ? MEASURE_LABEL[m] : 'No survey data'}</strong>
        <span>{s.surfaceType ?? s.pavementType ?? 'Surface not recorded'} · Life {life == null ? '—' : `${fmt(life, 1)} y`} · {s.surveyYear ?? '—'}</span>
      </div>
      <button className="pop-assess" onClick={onAssess}>Full assessment →</button>
    </>
  )
}

const SUMMARY_ROWS: { key: Indicator; title: string }[] = [
  { key: 'pci', title: 'Pavement condition (PCI)' },
  { key: 'iri', title: 'Roughness (IRI)' },
  { key: 'cracking', title: 'Cracking' },
  { key: 'potholes', title: 'Potholes' },
  { key: 'rutting', title: 'Rutting' },
]

function RoadCard({ road, ind, onPick, onClose }: { road: RoadSummary; ind: Indicator; onPick: (i: Indicator) => void; onClose?: () => void }) {
  const policy = usePolicy()
  const navigate = useNavigate()
  const secs = road.sections
  const isRoad = !!onClose // a single road is open, not the whole network
  const avgPci = wavg(secs, (s) => s.pci)
  const avgIri = wavg(secs, (s) => s.iri)
  const headline = (i: Indicator) => {
    if (i === 'pci') {
      const k = averagePciClass(secs, policy)
      return `Avg PCI ${fmt(avgPci, 0)}${k.cat == null ? '' : ` · ${CAT_NAMES[k.cat]}`}`
    }
    if (i === 'iri') return `Avg IRI ${fmt(avgIri, 1)} m/km`
    const k = roadClass(road, i, policy)
    return k == null ? '' : `Mostly ${CAT_NAMES[k]}`
  }
  const headTitle = (i: Indicator) =>
    i === 'pci' || i === 'iri'
      ? "Length-weighted average of the road's sections"
      : 'The status that covers the most length of the road (a tie goes to the worse status)'
  return (
    <aside className="road-card" aria-label={`Summary of road ${road.routeId}`}>
      <div className="rc-head">
        <div>
          <strong className="mono">{road.routeId}</strong>
          <div className="rc-sub">{road.routeName !== road.routeId ? `${road.routeName} · ` : ''}{road.category} · {fmt(road.lengthKm, 1)} km · {secs.length} sections</div>
        </div>
        {onClose && <button className="fp-btn" aria-label="Clear road selection" onClick={onClose}>×</button>}
      </div>
      <div className="rc-body">
        {SUMMARY_ROWS.map((r) => {
          const d = distribution(secs, r.key, policy)
          const cats = catsFor(r.key)
          const part = shares([...d.km, d.none]) // the five classes, then no record
          return (
            <div key={r.key} className="rc-item">
            <button className={`rc-row${ind === r.key ? ' on' : ''}`} aria-pressed={ind === r.key} onClick={() => onPick(r.key)} title="Colour the map by this">
              <span className="rc-top"><span>{r.title}</span><strong title={headTitle(r.key)}>{headline(r.key)}</strong></span>
              <span className="rc-bar" role="img" aria-label={`${r.title}: ${cats.map((c) => `${CAT_NAMES[c]} ${fmt(d.km[c], 1)} km`).join(', ')}`}>
                {cats.map((c) => d.km[c] > 0 && <i key={c} style={{ flexGrow: d.km[c], background: CAT_COLOURS[c] }} />)}
                {d.none > 0 && <i style={{ flexGrow: d.none, background: NO_DATA_COLOUR }} />}
              </span>
              <span className="rc-key">
                {cats.map((c) => (
                  <span key={c}><b style={{ background: CAT_COLOURS[c] }} />{CAT_NAMES[c]} {fmt(part[c], 1)}% · {fmt(d.km[c], 1)} km</span>
                ))}
                {d.none > 0 && <span><b style={{ background: NO_DATA_COLOUR }} />No record {fmt(part[d.km.length], 1)}% · {fmt(d.none, 1)} km</span>}
              </span>
            </button>
            <button className="rc-open" aria-label={`Open ${r.title} on the Condition summary map`} title="Open this on the Condition summary map"
              onClick={() => navigate(`/summary?ind=${r.key}${isRoad ? `&road=${encodeURIComponent(road.routeId)}` : ''}`)}>
              {Icons.open}
            </button>
            </div>
          )
        })}
        <p className="rc-note">Select a row to colour the map by it.</p>
      </div>
    </aside>
  )
}
