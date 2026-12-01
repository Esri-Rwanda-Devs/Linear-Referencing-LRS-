import { useMemo, useState } from 'react'
import { CatPill, GoTo, PageHead, YearSelect } from '../components/Common'
import { CAT, CAT_COLOURS, CAT_NAMES, DEFAULT_POLICY, MEASURES, type PciLimits, type Policy, type Surface } from '../config/pavement'
import { fmt, rwfM } from '../lib/format'
import { useAuth } from '../lib/auth'
import { byRoad, needsFor, totalKm, wavg } from '../lib/pavement'
import { logChange, logStore, policyStore, usePolicy } from '../lib/policy'
import { useSections } from '../lib/useSections'

type Tab = 'policy' | 'det' | 'voc'
const LIMIT_KEYS: (keyof PciLimits)[] = ['excellent', 'good', 'fair', 'poor']

/** A number with minus and plus buttons; every committed change is written to the change log. */
function Stepper({ label, value, step, min, max, unit, onChange }: {
  label: string; value: number; step: number; min: number; max: number; unit?: string; onChange: (v: number) => void
}) {
  const set = (v: number) => onChange(Math.min(max, Math.max(min, Math.round(v * 100) / 100)))
  return (
    <div className="stepper">
      <button aria-label={`Lower ${label}`} onClick={() => set(value - step)}>−</button>
      <input aria-label={label} className="num-input" type="number" step={step} min={min} max={max} value={value}
        onChange={(e) => { const v = parseFloat(e.target.value); if (Number.isFinite(v)) set(v) }} />
      <button aria-label={`Raise ${label}`} onClick={() => set(value + step)}>+</button>
      {unit && <span className="unit">{unit}</span>}
    </div>
  )
}

export function Policy() {
  const data = useSections()
  const policy = usePolicy()
  const { user } = useAuth()
  const { entries } = logStore.use()
  const [tab, setTab] = useState<Tab>('policy')
  const [family, setFamily] = useState<'asphalt' | 'dressing'>('asphalt')

  const who = user?.fullName ?? user?.username ?? 'unknown'
  const update = (next: Policy, what: string) => { policyStore.set(next); logChange(what, who) }

  const needs = useMemo(() => needsFor(data.sections, policy), [data.sections, policy])
  const kmOf = (k: string) => needs.filter((n) => n.measure === k).reduce((t, n) => t + n.lengthKm, 0)
  const routineKm = totalKm(data.sections.filter((s) => s.pci != null)) - needs.reduce((t, n) => t + n.lengthKm, 0)
  const total = needs.reduce((t, n) => t + n.cost, 0)

  const whenText: Record<string, string> = {
    routine: `Good or Excellent (PCI ${policy.pci.paved.good}+ paved, ${policy.pci.unpaved.good}+ unpaved)`,
    reseal: 'Fair, surface dressing',
    overlay: 'Fair, asphalt surface',
    rehab: `Poor or Very Poor (PCI below ${policy.pci.paved.fair} paved, ${policy.pci.unpaved.fair} unpaved)`,
  }

  const setLimit = (sf: Surface, k: keyof PciLimits, v: number) =>
    update({ ...policy, pci: { ...policy.pci, [sf]: { ...policy.pci[sf], [k]: v } } }, `${CAT_NAMES[CAT[k]]} PCI limit for ${sf} roads set to ${v}`)

  const rate = policy.loss[family]
  const start = policy.after.rehab
  const proj = Array.from({ length: 11 }, (_, y) => ({ y, v: Math.max(0, Math.round(start - rate * y)) }))
  const roads = useMemo(() => byRoad(data.sections.filter((s) => s.iri != null)), [data.sections])

  const tabs: [Tab, string][] = [['policy', 'Maintenance policy and cost'], ['det', 'Deterioration set-up'], ['voc', 'Vehicle operating cost']]

  return (
    <main className="page">
      <PageHead crumb="Policy and costs" title="Standard measures, deterioration and operating costs">
        <YearSelect data={data} />
        <button className="btn" onClick={() => { policyStore.set(DEFAULT_POLICY); logChange('All settings reset to the sample values', who) }}>Reset to sample values</button>
      </PageHead>

      <div className="page-tabs" role="tablist">
        {tabs.map(([k, label]) => <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{label}</button>)}
      </div>

      <div className="cap-grid">
        {tab === 'policy' && (
          <>
            <section className="card table-card">
              <h3>Maintenance policy and cost</h3>
              <p className="muted-note">One standard set of remedial measures and what they cost. Needs and Programme use these, and the need on the network below is calculated from the current survey year.</p>
              <div className="table-scroll">
                <table className="data">
                  <thead><tr><th>Remedial measure</th><th>Used when</th><th className="num">Need on the network</th><th>Unit cost (RWF M per km)</th><th className="num">Cost of need (RWF M)</th></tr></thead>
                  <tbody>
                    {MEASURES.map((m) => {
                      const km = m.key === 'routine' ? routineKm : kmOf(m.key)
                      return (
                        <tr key={m.key} style={{ cursor: 'default' }}>
                          <td><strong>{m.name}</strong></td><td>{whenText[m.key]}</td><td className="num">{fmt(km, 1)} km</td>
                          <td>{m.key === 'routine'
                            ? <span className="muted-note" style={{ margin: 0 }}>Not costed here</span>
                            : <Stepper label={`unit cost of ${m.name}`} value={policy.rate[m.key]} step={5} min={5} max={5000}
                                onChange={(v) => update({ ...policy, rate: { ...policy.rate, [m.key]: v } }, `Unit cost of ${m.name.toLowerCase()} set to ${v}`)} />}</td>
                          <td className="num">{m.key === 'routine' ? '—' : fmt(km * policy.rate[m.key], 1)}</td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
              <p className="calc total" style={{ margin: '12px 0 0' }}>Total funding requirement at these rates: <strong>&nbsp;{rwfM(total)}</strong></p>
            </section>

            <aside className="card">
              <h3>Condition thresholds</h3>
              <p className="muted-note">They colour the map and decide the measure. A PCI on a shared edge belongs to the better class.</p>
              {(['paved', 'unpaved'] as const).map((sf) => (
                <div key={sf} className="limits">
                  <div className="sub-h">PCI · {sf} roads (lowest value of each class)</div>
                  {LIMIT_KEYS.map((k, i) => (
                    <div key={k} className="kv">
                      <CatPill cat={CAT[k]} text={CAT_NAMES[CAT[k]]} />
                      <Stepper label={`${CAT_NAMES[CAT[k]]} PCI limit, ${sf}`} value={policy.pci[sf][k]} step={1}
                        min={i === LIMIT_KEYS.length - 1 ? 1 : policy.pci[sf][LIMIT_KEYS[i + 1]] + 1} max={i === 0 ? 100 : policy.pci[sf][LIMIT_KEYS[i - 1]] - 1}
                        onChange={(v) => setLimit(sf, k, v)} />
                    </div>
                  ))}
                  <div className="kv"><CatPill cat={CAT.veryPoor} text="Very Poor" /><span className="muted-note" style={{ margin: 0 }}>below {policy.pci[sf].poor}</span></div>
                </div>
              ))}
              <div className="sub-h">Roughness (IRI) · sample values, RTDA to set</div>
              <div className="kv"><span>Good: IRI up to (m/km)</span><Stepper label="Good IRI limit" value={policy.iriGood} step={0.1} min={0.5} max={policy.iriFair} onChange={(v) => update({ ...policy, iriGood: v }, `Good IRI limit set to ${v}`)} /></div>
              <div className="kv"><span>Fair: IRI up to (m/km)</span><Stepper label="Fair IRI limit" value={policy.iriFair} step={0.1} min={policy.iriGood} max={20} onChange={(v) => update({ ...policy, iriFair: v }, `Fair IRI limit set to ${v}`)} /></div>
            </aside>
          </>
        )}

        {tab === 'det' && (
          <>
            <section className="card">
              <h3>Deterioration set-up</h3>
              <p className="muted-note">How fast pavements lose PCI and what each measure gives back. Used to work out remaining life and compare funding scenarios.</p>
              <div className="chips" role="group" aria-label="Surfacing">
                {(['asphalt', 'dressing'] as const).map((f) => (
                  <button key={f} className={`chip${family === f ? ' on' : ''}`} aria-pressed={family === f} onClick={() => setFamily(f)}>{f === 'asphalt' ? 'Asphalt concrete' : 'Surface dressing'}</button>
                ))}
              </div>
              <div className="kv" style={{ marginTop: 12 }}><span>Annual PCI loss</span>
                <Stepper label="Annual PCI loss" value={rate} step={0.5} min={0.5} max={8} unit="/ year"
                  onChange={(v) => update({ ...policy, loss: { ...policy.loss, [family]: v } }, `Deterioration rate for ${family === 'asphalt' ? 'asphalt' : 'surface dressing'} set to ${v}`)} />
              </div>
              <div className="proj" role="img" aria-label="Projected PCI by year after works">
                {proj.map((p) => (
                  <div key={p.y} className="proj-col">
                    <span>{p.v}</span>
                    <div style={{ height: p.v * 1.1, background: p.v >= policy.pci.paved.fair ? 'var(--accent)' : CAT_COLOURS[CAT.poor] }} />
                    <small>{p.y}</small>
                  </div>
                ))}
              </div>
              <p className="muted-note">Years after works, starting from PCI {start}. Red bars are Poor or worse on a paved road (PCI below {policy.pci.paved.fair}).</p>
            </section>
            <aside className="card">
              <h3>Benefit of each measure</h3>
              {(['reseal', 'overlay', 'rehab'] as const).map((k) => (
                <div className="kv" key={k}><span>{MEASURES.find((m) => m.key === k)!.name}: PCI after works</span>
                  <Stepper label={`PCI after ${k}`} value={policy.after[k]} step={1} min={40} max={100} onChange={(v) => update({ ...policy, after: { ...policy.after, [k]: v } }, `PCI after ${k} set to ${v}`)} />
                </div>
              ))}
              <p className="muted-note">Extra life in years is not set here: it follows from the PCI after works and the annual loss.</p>
            </aside>
          </>
        )}

        {tab === 'voc' && (
          <section className="card table-card">
            <h3>Vehicle operating cost (VOC)</h3>
            <div className="info-box">VOC needs the cost factors from RTDA (fuel, tyres, lubricant, labour, vehicle price, time) and AADT from the Traffic Management system. Neither is connected yet, so no cost is calculated. The table shows the roughness that will feed it.</div>
            <div className="table-scroll tall">
              <table className="data">
                <thead><tr><th>Road</th><th className="num">Length (km)</th><th className="num">Average IRI (m/km)</th><th className="num">AADT</th><th className="num">Total VOC per year</th></tr></thead>
                <tbody>
                  {roads.map((r) => (
                    <tr key={r.routeId} style={{ cursor: 'default' }}>
                      <td className="mono">{r.routeId}</td><td className="num">{fmt(r.lengthKm, 1)}</td>
                      <td className="num">{fmt(wavg(r.sections, (s) => s.iri), 1)}</td><td className="num muted">Traffic</td><td className="num muted">—</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        )}

        <section className="card">
          <h3>Who can change these</h3>
          <p className="muted-note">These settings are kept in this browser until a shared store is set up, so they apply only on this computer. Each change is logged with the user and date.</p>
          <ul className="log">
            {entries.slice(0, 6).map((e, i) => <li key={i}><div>{e.text}</div><small>{e.user} · {new Date(e.at).toLocaleString('en-GB')}</small></li>)}
            {entries.length === 0 && <li className="placeholder">No changes yet.</li>}
          </ul>
        </section>

        <section className="card">
          <h3>Where these are used</h3>
          <ul className="steps-list">
            <li>Thresholds: colours, condition shares and the choice of measure.</li>
            <li>Unit costs: needs and programme.</li>
            <li>Deterioration: remaining life and funding scenarios.</li>
          </ul>
        </section>

        <GoTo links={[{ to: '/programme', label: 'Go to the programme', primary: true }]} />
      </div>
    </main>
  )
}
