import { useMemo, useState } from "react";
import { Permit } from "../../auth/Access";
import { PERMISSIONS } from "../../auth/permissions";
import { useQuery } from "@tanstack/react-query";
import { DataNotice, InfoTip, Kpi, PageHead, YearSelect } from "../components/Common";
import { SectionMap } from "../components/SectionMap";
import { CAT_COLOURS, WORK_COLOURS, type Measure } from "../config/pavement";
import { downloadCsv, fmt, rwfM } from "../lib/format";
import {
  hdmHealth,
  runPriorityAnalysis,
  type HdmPriorityResponse,
  type HdmRoadInput,
  type HdmRoadResult,
} from "../lib/hdmApi";
import { byRoad, surfaceFamily, surfaceOf, wavg, type Section } from "../lib/pavement";
import { fundingPlan } from "../lib/fundingPlan";
import { usePolicy } from "../lib/policy";
import { useNetwork, useSections } from "../lib/useSections";
import {
  discoverLayers,
  loadLinks,
  type Link,
} from "../../traffic/lib/trafficData";

const FUNDED = "#0f6b4a";
const DEFERRED = "#d97706";
const POOR = CAT_COLOURS[3];
const VERY_POOR = CAT_COLOURS[4];
const OTHER = "#7b868c";
/** HDM-4 fair floor: PCI below 40 is Poor or Very Poor. */
const PCI_FAIR = 40;
const PCI_POOR = 20;
const PCI_W = 0.45;
const IRI_W = 0.35;
const VC_W = 0.2;

type StatusFilter = "all" | "funded" | "deferred";
type SurfaceFilter = "all" | "paved" | "unpaved";
type MeasureFilter = "all" | Exclude<Measure, "routine">;

function vcByRoute(links: Link[]): Map<string, number> {
  const bag = new Map<string, number[]>();
  for (const l of links) {
    if (l.vc == null || !l.routeId) continue;
    const list = bag.get(l.routeId) ?? [];
    list.push(l.vc);
    bag.set(l.routeId, list);
  }
  const out = new Map<string, number>();
  for (const [id, vals] of bag) out.set(id, Math.max(...vals));
  return out;
}

function parseBudget(text: string): number {
  const n = Number(String(text).replace(/,/g, "").trim());
  return Number.isFinite(n) && n >= 0 ? n : 0;
}

function packRows(rows: HdmRoadResult[], budget: number) {
  const ranked = [...rows].sort((a, b) => a.rank - b.rank);
  let left = budget;
  let spent = 0;
  let fundedKm = 0;
  let deferredKm = 0;
  let backlog = 0;
  const funded: HdmRoadResult[] = [];
  const deferred: HdmRoadResult[] = [];
  for (const r of ranked) {
    const can = r.measure !== "routine" && r.cost_rwf_m <= left + 1e-9;
    const row = { ...r, funded: can };
    if (can) {
      left -= r.cost_rwf_m;
      spent += r.cost_rwf_m;
      fundedKm += r.length_km;
      funded.push(row);
    } else {
      if (r.measure !== "routine") {
        backlog += r.cost_rwf_m;
        deferredKm += r.length_km;
      }
      deferred.push(row);
    }
  }
  return {
    funded,
    deferred,
    rows: [...funded, ...deferred],
    summary: {
      budget_rwf_m: budget,
      spent_rwf_m: spent,
      remaining_rwf_m: Math.max(0, left),
      funded_roads: funded.length,
      deferred_roads: deferred.filter((d) => d.measure !== "routine").length,
      funded_km: fundedKm,
      deferred_km: deferredKm,
      backlog_rwf_m: backlog,
    },
  };
}

function pciUrgencyText(pci: number | null) {
  if (pci == null) return "(no PCI) → 0.55 mid urgency";
  return `(100 − ${fmt(pci, 0)}) / 100`;
}

function iriUrgencyText(iri: number | null) {
  if (iri == null) return "(no IRI) → 0";
  if (iri <= 3.5) return `IRI ${fmt(iri, 1)} ≤ 3.5 → 0`;
  if (iri <= 5.5) return `0.35 + 0.35 × (${fmt(iri, 1)} − 3.5) / 2.0`;
  return `0.70 + 0.30 × (${fmt(iri, 1)} − 5.5) / 5.5`;
}

function vcUrgencyText(vc: number | null) {
  if (vc == null) return "(no V/C) → omitted, weights renormalised";
  if (vc < 0.85) return `0.40 × ${fmt(vc, 2)} / 0.85`;
  if (vc < 1) return `0.40 + 0.40 × (${fmt(vc, 2)} − 0.85) / 0.15`;
  return `V/C ${fmt(vc, 2)} ≥ 1.0 → 1.00`;
}

function isPoorRow(row: HdmRoadResult) {
  if (row.pci != null) return row.pci < PCI_FAIR;
  return row.measure === "rehab";
}

function poorColour(row: HdmRoadResult) {
  return row.pci != null && row.pci < PCI_POOR ? VERY_POOR : POOR;
}

function poorLabel(row: HdmRoadResult) {
  if (row.pci == null) return "Poor";
  return row.pci < PCI_POOR ? "Very poor" : "Poor";
}

function priorityText(row: HdmRoadResult) {
  const s = row.score;
  if (row.vc == null) {
    const wp = PCI_W / (PCI_W + IRI_W);
    const wi = IRI_W / (PCI_W + IRI_W);
    return `${fmt(wp, 2)} × ${fmt(s.pci_urgency, 2)} + ${fmt(wi, 2)} × ${fmt(s.iri_urgency, 2)}`;
  }
  return `${PCI_W} × ${fmt(s.pci_urgency, 2)} + ${IRI_W} × ${fmt(s.iri_urgency, 2)} + ${VC_W} × ${fmt(s.vc_urgency, 2)}`;
}

export function HdmPriority() {
  const data = useSections();
  const net = useNetwork();
  const policy = usePolicy();
  const [budgetText, setBudgetText] = useState("2000");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<HdmPriorityResponse | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [selId, setSelId] = useState<number | null>(null);
  const [q, setQ] = useState("");
  const [category, setCategory] = useState("all");
  const [surface, setSurface] = useState<SurfaceFilter>("all");
  const [status, setStatus] = useState<StatusFilter>("all");
  const [measure, setMeasure] = useState<MeasureFilter>("all");
  const [scoredKey, setScoredKey] = useState("");

  const budget = parseBudget(budgetText);
  const filterKey = `${category}|${surface}`;

  const health = useQuery({
    queryKey: ["hdm4-health"],
    queryFn: hdmHealth,
    refetchInterval: 30_000,
    retry: false,
  });

  const traffic = useQuery({
    queryKey: ["hdm4-vc-links"],
    queryFn: async () => {
      const layers = await discoverLayers();
      return loadLinks(layers.lines, null);
    },
    staleTime: 10 * 60_000,
    retry: 1,
  });

  const allRoads: HdmRoadInput[] = useMemo(() => {
    const vcMap = vcByRoute(traffic.data ?? []);
    return byRoad(data.sections).map((r) => {
      const rated = r.sections.filter((s) => s.lengthKm > 0);
      const pci = wavg(rated, (s) => s.pci);
      const iri = wavg(rated, (s) => s.iri);
      const sample = rated.find((s) => s.pci != null) ?? rated[0];
      const family = sample ? surfaceFamily(sample).family : "asphalt";
      const surf = sample ? surfaceOf(sample) : "paved";
      return {
        route_id: r.routeId,
        route_name: r.routeName !== r.routeId ? r.routeName : null,
        category: r.category,
        length_km: r.lengthKm,
        pci,
        iri,
        vc: vcMap.get(r.routeId) ?? null,
        surface: surf,
        family,
        sections: r.sections.length,
      };
    });
  }, [data.sections, traffic.data]);

  const categories = useMemo(() => {
    const set = new Set(allRoads.map((r) => r.category).filter((c): c is string => Boolean(c)));
    return [...set].sort((a, b) => a.localeCompare(b));
  }, [allRoads]);

  const scoredRoads = useMemo(() => {
    return allRoads.filter((r) => {
      if (category !== "all" && r.category !== category) return false;
      if (surface !== "all" && r.surface !== surface) return false;
      return true;
    });
  }, [allRoads, category, surface]);

  const packed = useMemo(() => {
    if (!result) return null;
    return packRows([...result.funded, ...result.deferred], budget);
  }, [result, budget]);

  const visible = useMemo(() => {
    if (!packed) return [];
    const needle = q.trim().toLowerCase();
    return packed.rows.filter((r) => {
      if (status === "funded" && !r.funded) return false;
      if (status === "deferred" && r.funded) return false;
      if (measure !== "all" && r.measure !== measure) return false;
      if (!needle) return true;
      return (
        r.route_id.toLowerCase().includes(needle) ||
        (r.route_name ?? "").toLowerCase().includes(needle) ||
        (r.category ?? "").toLowerCase().includes(needle)
      );
    });
  }, [packed, status, measure, q]);

  const byRoute = useMemo(() => {
    const m = new Map<string, HdmRoadResult>();
    if (!packed) return m;
    for (const r of packed.rows) m.set(r.route_id, r);
    return m;
  }, [packed]);

  const run = async () => {
    setBusy(true);
    setError(null);
    try {
      const out = await runPriorityAnalysis({
        budget_rwf_m: budget,
        roads: scoredRoads,
        rates: {
          reseal: policy.rate.reseal,
          overlay: policy.rate.overlay,
          rehab: policy.rate.rehab,
        },
        include_routine: false,
      });
      setResult(out);
      setScoredKey(filterKey);
      setOpenId(null);
      setSelId(null);
    } catch (e) {
      setResult(null);
      setError(e instanceof Error ? e.message : "Analysis failed");
    } finally {
      setBusy(false);
    }
  };

  const exportSheet = () => {
    if (!packed || !plan) return;
    downloadCsv(
      `hdm4-priority-${data.year ?? "all"}.csv`,
      [
        "Rank", "Funded", "Road", "Name", "Category", "Length km", "PCI", "IRI", "V/C",
        "PCI urgency", "IRI urgency", "V/C urgency", "Priority", "Value per RWF M",
        "Measure", "Cost RWF M", "Reasons",
      ],
      visible.map((r) => [
        r.rank, r.funded ? "yes" : "no", r.route_id, r.route_name, r.category, r.length_km,
        r.pci, r.iri, r.vc, r.score.pci_urgency, r.score.iri_urgency, r.score.vc_urgency,
        r.score.priority, r.value_per_rwf ?? "", r.measure_label, r.cost_rwf_m, r.reasons.join(" | "),
      ]),
    );
  };

  const exportReport = () => {
    if (!plan) return;
    downloadCsv(
      `hdm4-funding-report-${data.year ?? "all"}.csv`,
      ["Item", "Value"],
      [
        ["Budget (RWF M)", budget],
        ["Works need (RWF M)", plan.need.toFixed(2)],
        ["Allocated (RWF M)", plan.costs.reduce((t, line) => t + line.fundedCost, 0).toFixed(2)],
        ["PCI now", plan.now.pci ?? ""],
        [`PCI after ${plan.years} years, no capital works`, plan.doNothing.pci ?? ""],
        [`PCI after ${plan.years} years, funded programme`, plan.withProgramme.pci ?? ""],
        ["PCI points gained versus no works", plan.pciGain ?? ""],
        ["Poor km now", plan.now.poorKm],
        [`Poor km after ${plan.years} years, no capital works`, plan.doNothing.poorKm],
        [`Poor km after ${plan.years} years, funded programme`, plan.withProgramme.poorKm],
        ["Poor km avoided", plan.poorKmAvoided],
        ...plan.costs.flatMap((line) => [
          [`${line.label} need (RWF M)`, line.cost.toFixed(2)],
          [`${line.label} allocated (RWF M)`, line.fundedCost.toFixed(2)],
          [`${line.label} funded km`, line.fundedKm.toFixed(2)],
        ]),
        ["Narrative", plan.narrative],
      ],
    );
  };

  const chooseRoad = (id: string | null) => {
    setOpenId(id);
    setSelId(data.sections.find((s) => s.routeId === id)?.id ?? null);
  };

  const chooseSection = (s: Section | null) => {
    setSelId(s?.id ?? null);
    if (s) setOpenId(s.routeId);
  };

  const openRow = packed?.rows.find((r) => r.route_id === openId);
  const staleFilters = Boolean(result && scoredKey && scoredKey !== filterKey);
  const usedPct = packed && packed.summary.budget_rwf_m > 0
    ? Math.min(100, (packed.summary.spent_rwf_m / packed.summary.budget_rwf_m) * 100)
    : 0;
  const rateOf = (m: Measure) => (m === "routine" ? 0 : policy.rate[m]);
  const familyOf = (routeId: string) => allRoads.find((r) => r.route_id === routeId)?.family ?? "asphalt";
  const plan = packed ? fundingPlan(packed.rows, policy, budget, familyOf) : null;

  const colourOf = (s: Section) => {
    const row = byRoute.get(s.routeId);
    if (!row) return OTHER;
    if (status === "funded" && !row.funded) return OTHER;
    if (status === "deferred" && row.funded) return OTHER;
    if (measure !== "all" && row.measure !== measure) return OTHER;
    if (isPoorRow(row)) return poorColour(row);
    return row.funded ? FUNDED : DEFERRED;
  };

  return (
    <main className="page hdm">
      <PageHead crumb="HDM-4 priority" title="Budget priority and maintenance">
        <div className="hdm-toolbar">
          <YearSelect data={data} />
          
          <label className="inline-field hdm-budget">
            Budget (RWF M)
            <input
              className="input"
              type="text"
              inputMode="decimal"
              autoComplete="off"
              spellCheck={false}
              placeholder="Amount"
              value={budgetText}
              aria-label="Budget in RWF million"
              onChange={(e) => {
                const v = e.target.value.replace(/,/g, "");
                if (v === "" || /^\d*\.?\d{0,2}$/.test(v)) setBudgetText(v);
              }}
            />
          </label>
          <button
            type="button"
            className="btn primary"
            disabled={busy || data.loading || scoredRoads.length === 0}
            onClick={() => void run()}
          >
            {busy ? "Running…" : "Run analysis"}
          </button>
          <Permit permission={PERMISSIONS.pmsExport}>
            <button type="button" className="btn" disabled={!packed} onClick={exportSheet}>
              Export
            </button>
          </Permit>
          <Permit permission={PERMISSIONS.pmsExport}>
            <button type="button" className="btn" disabled={!plan} onClick={exportReport}>
              Funding report
            </button>
          </Permit>
        </div>
      </PageHead>

      <DataNotice data={data} />



      <section className="card hdm-filters" aria-label="Analysis filters">
        <label className="inline-field grow">
          Search
          <input
            className="input"
            value={q}
            placeholder="Road, name or category"
            onChange={(e) => setQ(e.target.value)}
          />
        </label>
        <label className="inline-field">
          Category
          <select className="select" value={category} onChange={(e) => setCategory(e.target.value)}>
            <option value="all">All categories</option>
            {categories.map((c) => (
              <option key={c} value={c}>{c}</option>
            ))}
          </select>
        </label>
        <label className="inline-field">
          Surface
          <select className="select" value={surface} onChange={(e) => setSurface(e.target.value as SurfaceFilter)}>
            <option value="all">All surfaces</option>
            <option value="paved">Paved</option>
            <option value="unpaved">Unpaved</option>
          </select>
        </label>
        <label className="inline-field">
          Status
          <select className="select" value={status} onChange={(e) => setStatus(e.target.value as StatusFilter)}>
            <option value="all">Funded and deferred</option>
            <option value="funded">Funded only</option>
            <option value="deferred">Deferred only</option>
          </select>
        </label>
        <label className="inline-field">
          Works
          <select className="select" value={measure} onChange={(e) => setMeasure(e.target.value as MeasureFilter)}>
            <option value="all">All works</option>
            <option value="reseal">Reseal</option>
            <option value="overlay">Overlay</option>
            <option value="rehab">Rehabilitation</option>
          </select>
        </label>
        <p className="hdm-filter-meta">
          {fmt(scoredRoads.length)} of {fmt(allRoads.length)} roads in this filter
          {packed ? ` · showing ${fmt(visible.length)} scored` : ""}
          {staleFilters ? " · category or surface changed — run again to rescore" : ""}
        </p>
      </section>

      {error && (
        <div className="error-box" role="alert">
          <strong>Analysis failed.</strong> {error}
        </div>
      )}

      {packed && (
        <>
          <section className="kpis">
            <Kpi
              label="Amount that will be used"
              value={rwfM(packed.summary.spent_rwf_m)}
              sub={`${rwfM(packed.summary.remaining_rwf_m)} left of ${rwfM(packed.summary.budget_rwf_m)}`}
              bar={usedPct}
              tone={FUNDED}
            />
            <Kpi
              label="Funded roads"
              value={fmt(packed.summary.funded_roads)}
              sub={`${fmt(packed.summary.funded_km, 1)} km`}
            />
            <Kpi
              label="Deferred"
              value={fmt(packed.summary.deferred_roads)}
              sub={`${fmt(packed.summary.deferred_km, 1)} km · backlog ${rwfM(packed.summary.backlog_rwf_m)}`}
              danger={packed.summary.deferred_roads > 0}
            />
            <Kpi
              label="Roads analysed"
              value={fmt(packed.rows.length)}
              sub={`${fmt(scoredRoads.filter((r) => r.vc != null).length)} with V/C in filter`}
            />
          </section>

          {plan && (
            <section className="hdm-plan">
              <section className="card">
                <h3>Cost estimate and budget</h3>
                <div className="table-scroll">
                  <table className="data">
                    <thead>
                      <tr>
                        <th>Treatment</th>
                        <th className="num">Rate (RWF M/km)</th>
                        <th className="num">Roads</th>
                        <th className="num">Need (km)</th>
                        <th className="num">Need (RWF M)</th>
                        <th className="num">Funded roads</th>
                        <th className="num">Allocated (km)</th>
                        <th className="num">Allocated (RWF M)</th>
                      </tr>
                    </thead>
                    <tbody>
                      {plan.costs.map((line) => (
                        <tr key={line.measure}>
                          <td>{line.label}</td>
                          <td className="num">{fmt(line.rate, 1)}</td>
                          <td className="num">{fmt(line.roads)}</td>
                          <td className="num">{fmt(line.lengthKm, 1)}</td>
                          <td className="num">{fmt(line.cost, 1)}</td>
                          <td className="num">{fmt(line.fundedRoads)}</td>
                          <td className="num">{fmt(line.fundedKm, 1)}</td>
                          <td className="num">{fmt(line.fundedCost, 1)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>

              <section className="kpis">
                <Kpi label="PCI now" value={plan.now.pci == null ? "—" : fmt(plan.now.pci, 1)} sub={`${fmt(plan.now.poorKm, 1)} km below PCI 40`} />
                <Kpi label={`PCI in ${plan.years} years, no works`} value={plan.doNothing.pci == null ? "—" : fmt(plan.doNothing.pci, 1)} sub={`${fmt(plan.doNothing.poorKm, 1)} poor km`} danger />
                <Kpi label={`PCI in ${plan.years} years, funded`} value={plan.withProgramme.pci == null ? "—" : fmt(plan.withProgramme.pci, 1)} sub={`${fmt(plan.withProgramme.poorKm, 1)} poor km`} tone={FUNDED} />
                <Kpi label="Impact of this budget" value={plan.pciGain == null ? "—" : `+${fmt(plan.pciGain, 1)} PCI`} sub={`${fmt(plan.poorKmAvoided, 1)} poor km avoided`} />
              </section>

              <section className="card">
                <h3>Funding report</h3>
                <p>{plan.narrative}</p>
                <p className="muted-note">
                  Rank uses condition urgency (PCI, IRI and V/C) and the PCI points gained per RWF million. The impact applies the policy PCI after works, then the yearly loss, for {plan.years} years.
                </p>
              </section>
            </section>
          )}

          <section className="card hdm-usage" aria-label="Budget packing">
            <div className="hdm-usage-head">
              <h3>Budget packing</h3>
              <span>
                {rwfM(packed.summary.spent_rwf_m)} of {rwfM(packed.summary.budget_rwf_m)} used
                {packed.summary.remaining_rwf_m > 0
                  ? ` · ${rwfM(packed.summary.remaining_rwf_m)} unused (next road costs more than what is left)`
                  : ""}
              </span>
            </div>
            <div className="hdm-usage-bar" title="Each block is a funded road, in rank order">
              {packed.summary.budget_rwf_m <= 0 ? (
                <div className="hdm-usage-empty">Enter a budget to pack works</div>
              ) : packed.funded.length === 0 ? (
                <div className="hdm-usage-empty">This amount does not fund any ranked works</div>
              ) : (
                <>
                  {packed.funded.map((r) => (
                    <button
                      key={r.route_id}
                      type="button"
                      className={`hdm-usage-seg${openId === r.route_id ? " on" : ""}`}
                      style={{
                        flexGrow: Math.max(r.cost_rwf_m, 0.01),
                        background: r.measure === "routine" ? OTHER : WORK_COLOURS[r.measure],
                      }}
                      title={`${r.route_id} · ${r.measure_label} · ${rwfM(r.cost_rwf_m)}`}
                      onClick={() => chooseRoad(r.route_id)}
                    >
                      {r.cost_rwf_m / packed.summary.budget_rwf_m > 0.08 ? r.route_id : ""}
                    </button>
                  ))}
                  {packed.summary.remaining_rwf_m > 0 && (
                    <div
                      className="hdm-usage-left"
                      style={{ flexGrow: packed.summary.remaining_rwf_m }}
                      title={`${rwfM(packed.summary.remaining_rwf_m)} unused`}
                    />
                  )}
                </>
              )}
            </div>
            <div className="hdm-legend">
              <span><i style={{ background: WORK_COLOURS.reseal }} /> Reseal {policy.rate.reseal} M/km</span>
              <span><i style={{ background: WORK_COLOURS.overlay }} /> Overlay {policy.rate.overlay} M/km</span>
              <span><i style={{ background: WORK_COLOURS.rehab }} /> Rehab {policy.rate.rehab} M/km</span>
              <span><i style={{ background: POOR }} /> Poor PCI on map</span>
              <span><i style={{ background: VERY_POOR }} /> Very poor PCI on map</span>
              <span><i style={{ background: FUNDED }} /> Funded (fair) on map</span>
              <span><i style={{ background: DEFERRED }} /> Deferred (fair) on map</span>
            </div>
          </section>

          <div className="hdm-workspace">
            <section className="card map-card compact">
              <div className="map-toolbar">
                <h3>Priority routes</h3>
                <span className="grow hint">
                  Red = poor / very poor PCI. Green = funded fair roads. Amber = deferred. Click a road for its formulas.
                </span>
              </div>
              {net.error && (
                <div className="error-box" role="alert">
                  Road network could not be loaded, so the map has no base lines. {(net.error as Error).message}
                </div>
              )}
              <SectionMap
                sections={data.sections}
                network={net.data ?? []}
                colourOf={colourOf}
                tipOf={(s) => {
                  const r = byRoute.get(s.routeId);
                  if (!r) return `${s.routeId} · not scored (good PCI / routine only)`;
                  const cond = isPoorRow(r) ? poorLabel(r) : "Fair or better";
                  return `${s.routeId} · ${cond} · rank ${r.rank} · ${r.measure_label} · ${rwfM(r.cost_rwf_m)} · ${r.funded ? "Funded" : "Deferred"}`;
                }}
                selectedId={selId}
                hoverId={null}
                onSelect={chooseSection}
                onHover={() => undefined}
                focusRoute={openId}
                showNames
                renderPopup={(s) => {
                  const r = byRoute.get(s.routeId);
                  return (
                    <div className="hdm-pop">
                      <strong>{s.routeId}</strong>
                      {r ? (
                        <>
                          <div>Rank {r.rank} · score {fmt(r.score.priority, 2)}</div>
                          {isPoorRow(r) && <div className="danger">{poorLabel(r)} PCI {fmt(r.pci, 0)}</div>}
                          <div>{r.measure_label} · {rwfM(r.cost_rwf_m)}</div>
                          <div>{r.funded ? "Funded" : "Deferred"}</div>
                        </>
                      ) : (
                        <div>Not in the scored list (routine / good condition).</div>
                      )}
                    </div>
                  );
                }}
              />
            </section>

            <aside className="card hdm-why">
              <h3>How this road is calculated</h3>
              {openRow ? (
                <>
                  <div className="detail-head">
                    <h3 className="mono" style={{ margin: 0 }}>{openRow.route_id}</h3>
                    <span className={openRow.funded ? "pill" : "pill warn"}>
                      {openRow.funded ? "Funded" : "Deferred"}
                    </span>
                    {isPoorRow(openRow) && <span className="pill danger">{poorLabel(openRow)}</span>}
                  </div>
                  {openRow.route_name && <p className="muted-note" style={{ marginTop: 4 }}>{openRow.route_name}</p>}
                  <ol className="hdm-calc">
                    <li>
                      <strong>PCI urgency</strong>
                      <code>{pciUrgencyText(openRow.pci)}</code>
                      <span>= {fmt(openRow.score.pci_urgency, 2)} · high PCI is good, so urgency falls as PCI rises</span>
                    </li>
                    <li>
                      <strong>IRI urgency</strong>
                      <code>{iriUrgencyText(openRow.iri)}</code>
                      <span>= {fmt(openRow.score.iri_urgency, 2)} · high IRI is poor ride quality</span>
                    </li>
                    <li>
                      <strong>V/C urgency</strong>
                      <code>{vcUrgencyText(openRow.vc)}</code>
                      <span>= {fmt(openRow.score.vc_urgency, 2)} · high V/C is congestion</span>
                    </li>
                    <li>
                      <strong>Priority score</strong>
                      <code>{priorityText(openRow)}</code>
                      <span>= {fmt(openRow.score.priority, 2)} · rank {openRow.rank}</span>
                    </li>
                    <li>
                      <strong>Works cost</strong>
                      <code>
                        {fmt(openRow.length_km, 2)} km × {fmt(rateOf(openRow.measure), 0)} RWF M/km
                      </code>
                      <span>= {rwfM(openRow.cost_rwf_m)} · {openRow.measure_label}</span>
                    </li>
                  </ol>
                  <ul className="rules hdm-reasons">
                    {openRow.reasons.map((reason) => (
                      <li key={reason}>{reason}</li>
                    ))}
                  </ul>
                </>
              ) : (
                <p className="placeholder">Select a road on the map or in the table to see the formulas with its numbers.</p>
              )}
            </aside>
          </div>

          <section className="card table-card">
            <h3>Priority list</h3>
            <p className="muted-note">
              Ranked by combined urgency. Poor and very poor PCI rows are red. Funded fair rows are green;
              deferred fair rows are amber.
            </p>
            <div className="table-scroll tall">
              <table className="data hdm-table">
                <thead>
                  <tr>
                    <th>Rank</th>
                    <th>Road</th>
                    <th className="num">
                      PCI
                      <InfoTip label="Pavement Condition Index">
                        High PCI is good. Urgency = (100 − PCI) / 100.
                      </InfoTip>
                    </th>
                    <th className="num">
                      IRI
                      <InfoTip label="International Roughness Index">
                        High IRI is poor. Good ≤ 3.5 m/km, fair to 5.5, poor above that.
                      </InfoTip>
                    </th>
                    <th className="num">
                      V/C
                      <InfoTip label="Volume over capacity">
                        High V/C is congestion. Warn at 0.85, critical at 1.0.
                      </InfoTip>
                    </th>
                    <th className="num">Score</th>
                    <th>Maintenance</th>
                    <th className="num">Cost</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {visible.map((r) => (
                    <tr
                      key={r.route_id}
                      className={`${isPoorRow(r) ? "poor" : r.funded ? "funded" : "deferred"}${openId === r.route_id ? " sel" : ""}`}
                      onClick={() => chooseRoad(r.route_id)}
                    >
                      <td>{r.rank}</td>
                      <td className="mono">
                        <strong>{r.route_id}</strong>
                        {r.route_name ? <div className="sub">{r.route_name}</div> : null}
                      </td>
                      <td className={`num${isPoorRow(r) ? " danger" : ""}`}>{fmt(r.pci, 0)}</td>
                      <td className="num">{fmt(r.iri, 1)}</td>
                      <td className="num">{fmt(r.vc, 2)}</td>
                      <td className="num">{fmt(r.score.priority, 2)}</td>
                      <td><strong>{r.measure_label}</strong></td>
                      <td className="num">{fmt(r.cost_rwf_m, 1)}</td>
                      <td>
                        {isPoorRow(r) && <span className="pill danger">{poorLabel(r)}</span>}{" "}
                        {r.funded ? <span className="pill">Funded</span> : <span className="pill warn">Deferred</span>}
                      </td>
                    </tr>
                  ))}
                  {visible.length === 0 && (
                    <tr>
                      <td colSpan={9} className="placeholder">No roads match these filters.</td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}

      {!result && !error && (
        <section className="card state">
          <h2>Set a budget and run</h2>
          
          <p className="muted-note">
            {/* {fmt(scoredRoads.length)} roads ready */}
            {traffic.isLoading ? " · loading V/C…" : ""}.
          </p>
        </section>
      )}
    </main>
  );
}
