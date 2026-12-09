import { useMemo, useState } from "react";
import { Permit } from "../../auth/Access";
import { PERMISSIONS } from "../../auth/permissions";
import { useNavigate, useSearchParams } from "react-router-dom";
import {
  CatPill,
  DataNotice,
  DominantTip,
  GoTo,
  Kpi,
  PageHead,
  WeightedTip,
} from "../components/Common";
import { Icons } from "../components/Icons";
import { SectionMap } from "../components/SectionMap";
import {
  CAT,
  CAT_COLOURS,
  CAT_NAMES,
  CAT_TEXT,
  isPoor,
  needsWork,
  PCI_CATS,
  type Cat,
  type Policy,
} from "../config/pavement";
import { downloadCsv, fmt, range, shares } from "../lib/format";
import {
  byRoad,
  catOf,
  isUnpaved,
  type Section,
  colourOfCat,
  type Indicator,
  ALL_INDICATORS,
  INDICATORS,
  nameOfCat,
  MEASURE_LABEL,
  measureFor,
  iriCat,
  roadClass,
  totalKm,
  wavg,
  catsFor,
  distribution,
  averagePciClass,
  pciClassOf,
  pciRanges,
  sectionPciCat,
  worstFirst,
} from "../lib/pavement";
import { usePolicy } from "../lib/policy";
import { useNetwork, useSections } from "../lib/useSections";

/** The value that covers the most length of a road, plus how many other values it has ("Bituminous +1"). */
function mostly(
  secs: Section[],
  pick: (s: Section) => string | null,
): { text: string; all: string } {
  const len = new Map<string, number>();
  for (const x of secs) {
    const v = pick(x);
    if (v) len.set(v, (len.get(v) ?? 0) + x.lengthKm);
  }
  const sorted = [...len.entries()].sort((a, b) => b[1] - a[1]);
  if (sorted.length === 0) return { text: "—", all: "No record" };
  return {
    text:
      sorted.length > 1
        ? `${sorted[0][0]} +${sorted.length - 1}`
        : sorted[0][0],
    all: sorted.map(([v, km]) => `${v}: ${fmt(km, 1)} km`).join("\n"),
  };
}

interface MetricInfo {
  title: string;
  what: string;
  /** One per class the metric can take, best first. */ rules: string[];
  road: string;
}

/** What each pavement metric is and how a section, then a road, gets its class. */
function metricInfo(ind: Indicator, p: Policy): MetricInfo {
  const distressRoad =
    "A road takes the status that covers the most length of its sections.";
  switch (ind) {
    case "pci":
      return {
        title: "Pavement Condition Index (PCI)",
        what: "A 0 to 100 score of the overall surface condition, worked out from the distresses found in a survey. 100 is a road in perfect condition.",
        rules: PCI_CATS.map(
          (c) =>
            `Paved ${pciRanges(p, "paved")[c]} · Unpaved ${pciRanges(p, "unpaved")[c]}`,
        ),
        road: "A road's PCI is the length-weighted average of its sections, checked against the paved or unpaved limits. A road with both surfaces takes the class covering the most length.",
      };
    case "iri":
      return {
        title: "International Roughness Index (IRI)",
        what: "Ride quality in metres of bump per kilometre, measured by a profiling vehicle. The lower the figure, the smoother the road.",
        rules: [
          `${p.iriGood} m/km or less`,
          `Up to ${p.iriFair} m/km`,
          `Above ${p.iriFair} m/km`,
        ],
        road: "A road's IRI is the length-weighted average of its sections, then checked against the same limits.",
      };
    case "cracking":
      return {
        title: "Cracking",
        what: "How much of the surface is cracked, recorded for each section as a degree from the survey.",
        rules: ["None, low or good", "Medium or fair", "High, poor or failed"],
        road: distressRoad,
      };
    case "ravelling":
      return {
        title: "Ravelling",
        what: "Loss of stones from the surfacing, which leaves it rough and open to water.",
        rules: ["None, low or good", "Medium or fair", "High, poor or failed"],
        road: distressRoad,
      };
    case "edgebreak":
      return {
        title: "Edge break",
        what: "The edge of the surfacing cracking or breaking away, which narrows the usable lane.",
        rules: ["None, low or good", "Medium or fair", "High, poor or failed"],
        road: distressRoad,
      };
    case "bleeding":
      return {
        title: "Bleeding",
        what: "Bitumen rising to the surface, leaving shiny patches that become slippery when wet.",
        rules: ["None, low or good", "Medium or fair", "High, poor or failed"],
        road: distressRoad,
      };
    case "depression":
      return {
        title: "Depression",
        what: "Low spots where the pavement has settled. They collect water and give a jolt to vehicles.",
        rules: ["None, low or good", "Medium or fair", "High, poor or failed"],
        road: distressRoad,
      };
    case "shoving":
      return {
        title: "Shoving",
        what: "The surfacing pushed into waves or ridges, usually where vehicles brake or turn.",
        rules: ["None, low or good", "Medium or fair", "High, poor or failed"],
        road: distressRoad,
      };
    case "shoulder":
      return {
        title: "Shoulder condition",
        what: "The state of the shoulder beside the carriageway, which supports the pavement edge and drains water away.",
        rules: ["None, low or good", "Medium or fair", "High, poor or failed"],
        road: distressRoad,
      };
    case "rutting":
      return {
        title: "Rutting",
        what: "Depressions that form in the wheel paths under traffic. They hold water and make steering harder.",
        rules: ["None, low or good", "Medium or fair", "High, poor or failed"],
        road: distressRoad,
      };
    default:
      return {
        title: "Potholes",
        what: "Bowl-shaped holes where the surface has broken away, recorded for each section as a degree from the survey.",
        rules: ["None, low or good", "Medium or fair", "High, poor or failed"],
        road: distressRoad,
      };
  }
}

/** Metrics shown at first glance; the Next button reveals the others, so the buttons stay on one row. */
const FIRST_METRICS: Indicator[] = [
  "pci",
  "iri",
  "potholes",
  "cracking",
  "depression",
];
const METRIC_PAGES = [
  FIRST_METRICS.map((k) => ALL_INDICATORS.find((i) => i.key === k)!),
  ALL_INDICATORS.filter((i) => !FIRST_METRICS.includes(i.key)),
];
const pageOf = (k: Indicator) => (FIRST_METRICS.includes(k) ? 0 : 1);

function MetricChips({
  value,
  onChange,
}: {
  value: Indicator;
  onChange: (k: Indicator) => void;
}) {
  const [page, setPage] = useState(() => pageOf(value));
  // When the metric is changed elsewhere, turn to the page that holds it.
  const [seen, setSeen] = useState(value);
  if (seen !== value) {
    setSeen(value);
    setPage(pageOf(value));
  }
  const other = page === 0 ? 1 : 0;
  const names = METRIC_PAGES[other].map((i) => i.short).join(", ");
  // The arrow is outlined when the chosen metric is on the page that is out of sight.
  const arrow = (
    <button
      type="button"
      className={`chip pager${pageOf(value) !== page ? " marked" : ""}`}
      aria-label={`Show ${names}`}
      title={`Show ${names}`}
      onClick={() => setPage(other)}
    >
      {page === 0 ? "Next ›" : "‹ Back"}
    </button>
  );
  return (
    <div className="chips metric-chips" role="group" aria-label="Metric">
      {page === 1 && arrow}
      {METRIC_PAGES[page].map((i) => (
        <button
          key={i.key}
          className={`chip${value === i.key ? " on" : ""}`}
          aria-pressed={value === i.key}
          onClick={() => onChange(i.key)}
        >
          {i.short}
        </button>
      ))}
      {page === 0 && arrow}
    </div>
  );
}

export function ConditionSummary() {
  const data = useSections();
  const net = useNetwork();
  const policy = usePolicy();
  // Arriving from a card on the Condition map: it can name the indicator and a road to highlight.
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const fromLink = params.get("ind");
  const [mapInd, setMapInd] = useState<Indicator>(
    ALL_INDICATORS.some((i) => i.key === fromLink)
      ? (fromLink as Indicator)
      : "pci",
  );
  const focusRoad = params.get("road");
  // Clicking a column of the roads chart keeps only the roads in that status, across the whole page and the map.
  // Road selectors: surface, and the metrics on which a road must be Poor.
  const [surface, setSurface] = useState<"all" | "paved" | "unpaved">("all");
  const [poorOn, setPoorOn] = useState<Indicator[]>([]);
  const [poorMode, setPoorMode] = useState<"any" | "all">("any");
  const [status, setStatus] = useState<Cat | "none" | null>(null);

  const assessed = useMemo(
    () => data.sections.filter((s) => s.pci != null),
    [data.sections],
  );
  // Every road, from all its sections, surveyed or not.
  const everyRoad = useMemo(() => byRoad(data.sections), [data.sections]);
  // A road is unpaved when most of its length is unpaved.
  const unpavedIds = useMemo(
    () =>
      new Set(
        everyRoad
          .filter((r) => totalKm(r.sections.filter(isUnpaved)) > r.lengthKm / 2)
          .map((r) => r.routeId),
      ),
    [everyRoad],
  );
  const allRoads = useMemo(
    () =>
      everyRoad.filter((r) => {
        if (surface === "paved" && unpavedIds.has(r.routeId)) return false;
        if (surface === "unpaved" && !unpavedIds.has(r.routeId)) return false;
        if (poorOn.length === 0) return true;
        const poor = poorOn.map((k) => isPoor(roadClass(r, k, policy)));
        return poorMode === "any" ? poor.some(Boolean) : poor.every(Boolean);
      }),
    [everyRoad, unpavedIds, surface, poorOn, poorMode, policy],
  );
  const filtersOn = surface !== "all" || poorOn.length > 0;
  const clearFilters = () => {
    setSurface("all");
    setPoorOn([]);
    setPoorMode("any");
    setStatus(null);
  };
  // Roads left after the status filter. The charts keep counting every road so another status can be picked.
  const visibleRoads = useMemo(
    () =>
      status == null
        ? allRoads
        : allRoads.filter((r) => {
            const k = roadClass(r, mapInd, policy);
            return status === "none" ? k == null : k === status;
          }),
    [allRoads, status, mapInd, policy],
  );
  const visibleIds = useMemo(
    () => new Set(visibleRoads.map((r) => r.routeId)),
    [visibleRoads],
  );
  const secs = useMemo(
    () => assessed.filter((s) => visibleIds.has(s.routeId)),
    [assessed, visibleIds],
  );
  const roads = useMemo(() => byRoad(secs), [secs]);
  // Every road takes the colour of its status on the chosen indicator, so the map matches the charts and the counts.
  const roadStatus = useMemo(
    () =>
      new Map(allRoads.map((r) => [r.routeId, roadClass(r, mapInd, policy)])),
    [allRoads, mapInd, policy],
  );
  const mapSections = useMemo(
    () => visibleRoads.flatMap((r) => r.sections),
    [visibleRoads],
  );
  const roadCounts = ALL_INDICATORS.map((i) => {
    const c = [0, 0, 0, 0, 0];
    let none = 0;
    for (const r of allRoads) {
      const k = roadClass(r, i.key, policy);
      if (k == null) none++;
      else c[k]++;
    }
    return { key: i.key, label: i.label, c, none };
  });
  // Roads that are Poor on at least one metric, with the status of every metric, worst first.
  const poorRows = useMemo(() => {
    const rows = visibleRoads.map((r) => {
      const cells = ALL_INDICATORS.map((i) => {
        const c = roadClass(r, i.key, policy);
        const value =
          i.key === "pci"
            ? wavg(r.sections, (x) => x.pci)
            : i.key === "iri"
              ? wavg(r.sections, (x) => x.iri)
              : null;
        return { key: i.key, cat: c, value };
      });
      const poorN = cells.filter((c) => isPoor(c.cat)).length;
      const poorKm = totalKm(
        r.sections.filter((x) =>
          ALL_INDICATORS.some((i) => isPoor(catOf(x, i.key, policy))),
        ),
      );
      return { road: r, cells, poorN, poorKm, pci: cells[0].value };
    });
    return rows
      .filter((r) => r.poorN > 0)
      .sort(
        (a, b) =>
          b.poorN - a.poorN ||
          (a.pci ?? 999) - (b.pci ?? 999) ||
          b.poorKm - a.poorKm,
      );
  }, [visibleRoads, policy]);
  const [mapFocus, setMapFocus] = useState<string | null>(null);
  // Length of sections that are Poor on the chosen metric, for each surface type (follows every filter).
  const surfacePoor = useMemo(() => {
    const m = new Map<
      string,
      { poor: number; total: number; sections: number }
    >();
    for (const r of visibleRoads) {
      for (const sec of r.sections) {
        const key = sec.surfaceType ?? "Not recorded";
        const v = m.get(key) ?? { poor: 0, total: 0, sections: 0 };
        v.total += sec.lengthKm;
        if (isPoor(catOf(sec, mapInd, policy))) {
          v.poor += sec.lengthKm;
          v.sections++;
        }
        m.set(key, v);
      }
    }
    const rows = [...m.entries()]
      .map(([surface, v]) => ({ surface, ...v }))
      .sort((a, b) => b.poor - a.poor || b.total - a.total);
    return {
      rows,
      max: Math.max(0, ...rows.map((r) => r.poor)),
      poor: rows.reduce((t, r) => t + r.poor, 0),
    };
  }, [visibleRoads, mapInd, policy]);
  const surfaceTotal = useMemo(() => {
    const rows = [...surfacePoor.rows].sort((a, b) => b.total - a.total);
    return {
      rows,
      max: Math.max(0, ...rows.map((r) => r.total)),
      km: rows.reduce((t, r) => t + r.total, 0),
    };
  }, [surfacePoor]);
  const totalShare = shares(surfaceTotal.rows.map((r) => r.total));
  const metric = roadCounts.find((r) => r.key === mapInd)!;
  const metricLabel = ALL_INDICATORS.find((i) => i.key === mapInd)!.short;
  const about = metricInfo(mapInd, policy);
  // Length of the shown roads in each class for the chosen metric; sections with no record count as None.
  const metricKm = useMemo(
    () => distribution(mapSections, mapInd, policy),
    [mapSections, mapInd, policy],
  );
  const mapCats = catsFor(mapInd);
  const chartMax = Math.max(1, ...metric.c, metric.none);
  const chartCols: {
    key: Cat | "none";
    label: string;
    n: number;
    colour: string;
  }[] = [
    ...mapCats.map((c) => ({
      key: c,
      label: CAT_NAMES[c],
      n: metric.c[c],
      colour: CAT_COLOURS[c],
    })),
    { key: "none", label: "No record", n: metric.none, colour: "#7b868c" },
  ];
  // Switching metric drops a class filter the new metric does not have (IRI has no Very Poor, for instance).
  const chooseMetric = (k: Indicator) => {
    setMapInd(k);
    if (status != null && status !== "none" && !catsFor(k).includes(status))
      setStatus(null);
  };
  const poorWords = mapInd === "pci" ? "Poor or Very Poor" : "Poor";
  const metricShare = shares([...metricKm.km, metricKm.none]); // the five classes, then no record

  const tot = totalKm(secs);
  const kmBy = PCI_CATS.map((c) =>
    totalKm(secs.filter((s) => sectionPciCat(s, policy) === c)),
  );
  const goodKm = kmBy[CAT.excellent] + kmBy[CAT.good];
  const poorKm = kmBy[CAT.poor] + kmBy[CAT.veryPoor];
  const pci = wavg(secs, (s) => s.pci);
  const iri = wavg(secs, (s) => s.iri);
  const overall = averagePciClass(secs, policy);
  const iriClass = iri == null ? null : iriCat(iri, policy);
  const needs = secs.filter((s) => needsWork(sectionPciCat(s, policy))).length;
  const worst = useMemo(
    () => [...secs].sort(worstFirst(policy)).slice(0, 10),
    [secs, policy],
  );
  const pctOf = (v: number) => (tot ? Math.round((v / tot) * 100) : 0);

  const roadColour = (list: Section[]) =>
    colourOfCat(pciClassOf(list, policy).cat);

  /** The Poor roads table as shown, with the current filters applied. Opens directly in Excel. */
  const exportPoor = () => {
    const values = (secList: Section[], pick: (s: Section) => string | null) =>
      mostly(secList, pick).all.replace(/\n/g, "; ");
    downloadCsv(
      `poor-roads-by-metric-${data.year ?? "all"}.csv`,
      [
        "Road",
        "Class",
        "Pavement category",
        "Pavement type",
        "Length km",
        ...ALL_INDICATORS.map((i) => `${i.short} status`),
        "Avg PCI",
        "Avg IRI",
        "Poor on (metrics)",
        "Poor length km",
      ],
      poorRows.map((r) => [
        r.road.routeId,
        r.road.category,
        values(r.road.sections, (x) => x.pavementCategory),
        values(r.road.sections, (x) => x.pavementType),
        r.road.lengthKm.toFixed(3),
        ...r.cells.map((c) => nameOfCat(c.cat)),
        r.cells.find((c) => c.key === "pci")?.value?.toFixed(1),
        r.cells.find((c) => c.key === "iri")?.value?.toFixed(2),
        r.poorN,
        r.poorKm.toFixed(3),
      ]),
    );
  };

  const exportReport = () =>
    downloadCsv(
      `condition-summary-${data.year ?? "all"}.csv`,
      ["Road", "Class", "Paved km", "Avg PCI", "Avg IRI", "Poor km"],
      roads.map((r) => [
        r.routeId,
        r.category,
        r.lengthKm.toFixed(2),
        wavg(r.sections, (s) => s.pci)?.toFixed(1),
        wavg(r.sections, (s) => s.iri)?.toFixed(2),
        totalKm(
          r.sections.filter((s) => isPoor(sectionPciCat(s, policy))),
        ).toFixed(2),
      ]),
    );

  return (
    <main className="page">
      <PageHead
        crumb="Condition summary"
        title="Network status, deterioration and performance"
      >
        <Permit permission={PERMISSIONS.pmsExport}>
          <button
            className="btn"
            onClick={exportReport}
            disabled={roads.length === 0}
          >
            Export report
          </button>
        </Permit>
      </PageHead>
      <DataNotice data={data} />

      <section className="kpis compact">
        <Kpi
          icon={Icons.paved}
          tone="#3b6fb6"
          label="Paved length"
          value={data.loading ? "…" : `${fmt(tot, 1)} km`}
          sub={`${roads.length} roads`}
        />
        <Kpi
          icon={Icons.gauge}
          tone={overall.cat == null ? "#0f8a8a" : CAT_COLOURS[overall.cat]}
          tint={needsWork(overall.cat)}
          danger={isPoor(overall.cat)}
          label="Average PCI"
          value={data.loading ? "…" : fmt(pci, 1)}
          bar={pci ?? 0}
          sub={
            <>
              {overall.cat == null
                ? "Length-weighted"
                : `${CAT_NAMES[overall.cat]} · weighted`}{" "}
              <WeightedTip />
            </>
          }
        />
        <Kpi
          icon={Icons.rough}
          tone={iriClass == null ? "#0f8a8a" : CAT_COLOURS[iriClass]}
          tint={needsWork(iriClass)}
          danger={isPoor(iriClass)}
          label="Average IRI"
          value={data.loading ? "…" : `${fmt(iri, 1)} m/km`}
          sub={
            <>
              Length-weighted <WeightedTip />
            </>
          }
        />
        <Kpi
          icon={Icons.poor}
          tone={CAT_COLOURS[CAT.poor]}
          label="Poor length"
          value={`${fmt(poorKm, 1)} km`}
          sub={`${pctOf(poorKm)}% Poor or Very Poor`}
          bar={pctOf(poorKm)}
        />
        <Kpi
          icon={Icons.action}
          tone="#c2410c"
          label="Sections needing action"
          value={fmt(needs)}
          sub="PCI Fair or worse"
        />
      </section>

      <section className="card filter-bar" aria-label="Select roads">
        <div className="fb-group">
          <span className="fb-label">Surface</span>
          <div className="seg seg-sm" role="group" aria-label="Surface">
            {(
              [
                ["all", "All roads", everyRoad.length],
                ["paved", "Paved", everyRoad.length - unpavedIds.size],
                ["unpaved", "Unpaved", unpavedIds.size],
              ] as const
            ).map(([k, label, n]) => (
              <button
                key={k}
                className={surface === k ? "on" : ""}
                aria-pressed={surface === k}
                onClick={() => setSurface(k)}
              >
                {label} <span className="fb-n">{fmt(n)}</span>
              </button>
            ))}
          </div>
        </div>
        <div className="fb-group">
          <span className="fb-label">Poor condition on</span>
          <div
            className="chips"
            role="group"
            aria-label="Metrics on which the road must be Poor"
          >
            {ALL_INDICATORS.map((i) => (
              <button
                key={i.key}
                className={`chip${poorOn.includes(i.key) ? " on" : ""}`}
                aria-pressed={poorOn.includes(i.key)}
                onClick={() =>
                  setPoorOn((cur) =>
                    cur.includes(i.key)
                      ? cur.filter((k) => k !== i.key)
                      : [...cur, i.key],
                  )
                }
              >
                {i.short}
              </button>
            ))}
          </div>
          {poorOn.length > 1 && (
            <div className="seg seg-sm" role="group" aria-label="Match">
              <button
                className={poorMode === "any" ? "on" : ""}
                onClick={() => setPoorMode("any")}
                title="Poor on at least one of the chosen metrics"
              >
                Any
              </button>
              <button
                className={poorMode === "all" ? "on" : ""}
                onClick={() => setPoorMode("all")}
                title="Poor on every chosen metric"
              >
                All
              </button>
            </div>
          )}
          <div className="fb-end">
            <button
              className={`btn sm map-btn${filtersOn || status != null ? " primary" : ""}`}
              onClick={clearFilters}
              disabled={!filtersOn && status == null}
            >
              {Icons.clear}Clear filters
            </button>
          </div>
        </div>
      </section>

      <div className="cap-grid">
        {/* The chart card and the map share the row, half each. */}
        <div className="metric-pair">
          <section className="card">
            <div className="card-head metric-head">
              <h3>Condition by metric</h3>
              <MetricChips value={mapInd} onChange={chooseMetric} />
            </div>

            {status != null && (
              <div className="filter-banner" role="status">
                <span>
                  Showing <strong>{fmt(visibleRoads.length)}</strong>{" "}
                  {visibleRoads.length === 1 ? "road" : "roads"} with{" "}
                  <strong>
                    {status === "none" ? "no record" : CAT_NAMES[status]}
                  </strong>{" "}
                  {metricLabel}. KPIs, tables, length bar and map follow this
                  filter.
                </span>
                <button className="btn sm" onClick={() => setStatus(null)}>
                  Clear filter
                </button>
              </div>
            )}
            <div className="sub-h">Length in each status · {about.title}</div>
            <div
              className="dist-bar"
              role="img"
              aria-label={`Share of length in each ${metricLabel} status`}
            >
              {mapCats.map((c) => (
                <div
                  key={c}
                  style={{
                    flexGrow: metricKm.km[c],
                    background: CAT_COLOURS[c],
                    color: CAT_TEXT[c],
                  }}
                  title={`${CAT_NAMES[c]}: ${fmt(metricKm.km[c], 1)} km`}
                >
                  {metricKm.total && metricKm.km[c] / metricKm.total >= 0.08
                    ? `${fmt(metricShare[c], 1)}%`
                    : ""}
                </div>
              ))}
              {metricKm.none > 0 && (
                <div
                  style={{
                    flexGrow: metricKm.none,
                    background: "#7b868c",
                    color: "#fff",
                  }}
                  title={`No record: ${fmt(metricKm.none, 1)} km`}
                >
                  {metricKm.none / metricKm.total >= 0.08
                    ? `${fmt(metricShare[metricKm.km.length], 1)}%`
                    : ""}
                </div>
              )}
            </div>
            <div className="map-legend" style={{ border: 0, padding: "10px 0 0" }}>
              {mapCats.map((c) => (
                <span key={c} className="map-legend-item">
                  <i style={{ background: CAT_COLOURS[c] }} />
                  {CAT_NAMES[c]}: {fmt(metricKm.km[c], 1)} km
                </span>
              ))}
              {metricKm.none > 0 && (
                <span className="map-legend-item">
                  <i style={{ background: "#7b868c" }} />
                  No record: {fmt(metricKm.none, 1)} km
                </span>
              )}
            </div>

            <div className="metric-split">
              <div>
                <div className="sub-h">Number of roads in each status</div>
                <div
                  className="road-chart tall"
                  style={{
                    gridTemplateColumns: `repeat(${chartCols.length}, minmax(0, 1fr))`,
                  }}
                  role="img"
                  aria-label={`Roads by ${metricLabel} status: ${chartCols.map((c) => `${c.label} ${c.n}`).join(", ")}`}
                >
                  {chartCols.map((c) => (
                    <button
                      key={c.key}
                      className={`rc-col${status === c.key ? " on" : ""}${status != null && status !== c.key ? " off" : ""}`}
                      aria-pressed={status === c.key}
                      disabled={c.n === 0}
                      title={
                        c.n === 0
                          ? `${c.label}: no roads`
                          : `${c.label}: ${c.n} of ${allRoads.length} roads. Click to ${status === c.key ? "clear the filter" : "show only these roads"}`
                      }
                      onClick={() => setStatus(status === c.key ? null : c.key)}
                    >
                      <span className="rc-n">{fmt(c.n)}</span>
                      <div
                        className="rc-fill"
                        style={{
                          height: `calc((100% - 52px) * ${c.n / chartMax})`,
                          background: c.colour,
                        }}
                      />
                      <span className="rc-label">{c.label}</span>
                    </button>
                  ))}
                </div>
              </div>

              <div className="about-metric">
                <div className="sub-h">About this metric</div>
                <p>{about.what}</p>
                <dl className="rules">
                  {mapCats.map((c, i) => (
                    <div key={c}>
                      <dt>
                        <i style={{ background: CAT_COLOURS[c] }} />
                        {CAT_NAMES[c]}
                      </dt>
                      <dd>{about.rules[i]}</dd>
                    </div>
                  ))}
                </dl>
              </div>
            </div>
            {/* Runs across the foot of the card, under both the chart and the class limits. */}
            <p className="how road-rule">
              <strong>For a road.</strong> {about.road}
              {mapInd === "pci" || mapInd === "iri" ? (
                <>
                  {" "}
                  <WeightedTip />
                </>
              ) : (
                <>
                  {" "}
                  <DominantTip />
                </>
              )}
            </p>
          </section>

          <aside className="card map-half">
            {/* Follows the metric chosen on the charts; the key replays the entrance animation on each change. */}
            <h3 className="map-title" key={mapInd} aria-live="polite">
              {Icons.pin}
              <span>{about.title}</span>
            </h3>
            <div className="sum-map">
              {data.loading ? (
                <div className="skeleton" style={{ height: "100%" }} />
              ) : (
                <SectionMap
                  network={
                    status == null
                      ? (net.data ?? [])
                      : (net.data ?? []).filter((r) =>
                          visibleIds.has(r.routeId),
                        )
                  }
                  sections={mapSections}
                  colourOf={(sec) =>
                    colourOfCat(roadStatus.get(sec.routeId) ?? null)
                  }
                  tipOf={(sec) =>
                    `${sec.routeId} · ${nameOfCat(roadStatus.get(sec.routeId) ?? null)}`
                  }
                  selectedId={null}
                  focusRoute={
                    mapFocus && mapSections.some((x) => x.routeId === mapFocus)
                      ? mapFocus
                      : focusRoad &&
                          mapSections.some((x) => x.routeId === focusRoad)
                        ? focusRoad
                        : null
                  }
                  onSelect={() => undefined}
                  showNames
                />
              )}
            </div>
            <div className="map-legend" style={{ border: 0, padding: "10px 0 0" }}>
              {mapCats.map((c) => (
                <span key={c} className="map-legend-item">
                  <i style={{ background: CAT_COLOURS[c] }} />
                  {CAT_NAMES[c]}
                </span>
              ))}
              <span className="map-legend-item">
                <i style={{ background: colourOfCat(null) }} />
                No records
              </span>
            </div>
          </aside>
        </div>

        <div className="surf-pair">
          <section className="card">
            <div className="card-head metric-head">
              <h3>Poor length by surface type</h3>
              <MetricChips value={mapInd} onChange={chooseMetric} />
            </div>
            <p className="muted-note">
              Length of sections that are {poorWords} on {metricLabel}, for each
              surface type. {fmt(surfacePoor.poor, 1)} km in total.
            </p>
            <div
              className="surf-chart"
              role="img"
              aria-label={`Poor ${metricLabel} length by surface type: ${surfacePoor.rows.map((r) => `${r.surface} ${fmt(r.poor, 1)} km`).join(", ")}`}
            >
              {surfacePoor.rows.map((r) => (
                <div
                  key={r.surface}
                  className="surf-row"
                  title={`${r.surface}: ${fmt(r.poor, 1)} km ${poorWords} out of ${fmt(r.total, 1)} km, in ${r.sections} sections`}
                >
                  <span className="surf-name">{r.surface}</span>
                  <div className="surf-track">
                    <div
                      style={{
                        width: `${surfacePoor.max ? (r.poor / surfacePoor.max) * 100 : 0}%`,
                        background: CAT_COLOURS[CAT.poor],
                      }}
                    />
                  </div>
                  <span className="surf-val">
                    <strong>{fmt(r.poor, 1)} km</strong> ·{" "}
                    {r.total ? Math.round((r.poor / r.total) * 100) : 0}% of{" "}
                    {fmt(r.total, 1)} km
                  </span>
                </div>
              ))}
              {!data.loading && surfacePoor.rows.length === 0 && (
                <div className="placeholder">No sections to show.</div>
              )}
            </div>
          </section>
          <section className="card">
            <div className="card-head">
              <h3>Total length by surface type</h3>
              <span className="muted-note" style={{ margin: 0 }}>
                {fmt(surfaceTotal.km, 1)} km in total
              </span>
            </div>
            <p className="muted-note">
              Length of all sections for each surface type, whatever their
              condition.
            </p>
            <div
              className="surf-chart"
              role="img"
              aria-label={`Total length by surface type: ${surfaceTotal.rows.map((r) => `${r.surface} ${fmt(r.total, 1)} km`).join(", ")}`}
            >
              {surfaceTotal.rows.map((r, i) => (
                <div
                  key={r.surface}
                  className="surf-row"
                  title={`${r.surface}: ${fmt(r.total, 1)} km`}
                >
                  <span className="surf-name">{r.surface}</span>
                  <div className="surf-track">
                    <div
                      style={{
                        width: `${surfaceTotal.max ? (r.total / surfaceTotal.max) * 100 : 0}%`,
                        background: "var(--accent)",
                      }}
                    />
                  </div>
                  <span className="surf-val">
                    <strong>{fmt(r.total, 1)} km</strong> ·{" "}
                    {fmt(totalShare[i], 1)}% of the length
                  </span>
                </div>
              ))}
              {!data.loading && surfaceTotal.rows.length === 0 && (
                <div className="placeholder">No sections to show.</div>
              )}
            </div>
          </section>
        </div>

        <section className="card table-card">
          <div className="card-head">
            <h3>Poor roads by metric</h3>
            <div className="head-actions">
              <span className="muted-note" style={{ margin: 0 }}>
                {fmt(poorRows.length)} of {fmt(visibleRoads.length)} roads are
                Poor on at least one metric
              </span>
              <Permit permission={PERMISSIONS.pmsExport}>
                <button
                  className="btn sm primary map-btn"
                  onClick={exportPoor}
                  disabled={poorRows.length === 0}
                  title="Download this table as a CSV file that opens in Excel"
                >
                  {Icons.download}Export CSV
                </button>
              </Permit>
            </div>
          </div>
          <p className="muted-note">
            Each road shows its status on every metric. Roads with the most Poor
            metrics come first. Pavement category and type show the value
            covering the most length of the road, with "+1" when it has others
            (hover to see them all). Select a row to find the road on the map.
          </p>
          <div className="table-scroll tall">
            <table className="data">
              <thead>
                <tr>
                  <th>Road</th>
                  <th>Class</th>
                  <th>Pavement category</th>
                  <th>Pavement type</th>
                  <th className="num">Length (km)</th>
                  {ALL_INDICATORS.map((i) => (
                    <th key={i.key}>{i.short}</th>
                  ))}
                  <th className="num">Poor on</th>
                  <th className="num">Poor length (km)</th>
                  <th>Map</th>
                </tr>
              </thead>
              <tbody>
                {poorRows.map((r) => (
                  <tr
                    key={r.road.routeId}
                    className={mapFocus === r.road.routeId ? "sel" : ""}
                    onClick={() => {
                      setMapFocus(
                        mapFocus === r.road.routeId ? null : r.road.routeId,
                      );
                      document.querySelector(".sum-map")?.scrollIntoView({
                        behavior: "smooth",
                        block: "center",
                      });
                    }}
                  >
                    <td className="mono">{r.road.routeId}</td>
                    <td>{r.road.category}</td>
                    {[
                      mostly(r.road.sections, (x) => x.pavementCategory),
                      mostly(r.road.sections, (x) => x.pavementType),
                    ].map((m, i) => (
                      <td key={i} title={m.all}>
                        {m.text}
                      </td>
                    ))}
                    <td className="num">{fmt(r.road.lengthKm, 1)}</td>
                    {r.cells.map((c) => (
                      <td key={c.key}>
                        <span title={nameOfCat(c.cat)}>
                          <CatPill
                            cat={c.cat}
                            text={
                              c.value != null
                                ? c.key === "iri"
                                  ? fmt(c.value, 1)
                                  : fmt(c.value, 0)
                                : nameOfCat(c.cat)
                            }
                          />
                        </span>
                      </td>
                    ))}
                    <td className="num">
                      <strong>{r.poorN}</strong> of {ALL_INDICATORS.length}
                    </td>
                    <td className="num">{fmt(r.poorKm, 1)}</td>
                    <td>
                      <button
                        className="btn sm map-btn"
                        title={`Show ${r.road.routeId} on the Condition map`}
                        aria-label={`Show ${r.road.routeId} on the Condition map`}
                        onClick={(e) => {
                          e.stopPropagation();
                          // Open the map coloured by the first metric on which this road is Poor.
                          const worst =
                            r.cells.find(
                              (c) =>
                                isPoor(c.cat) &&
                                INDICATORS.some((i) => i.key === c.key),
                            )?.key ?? "pci";
                          navigate(
                            `/?road=${encodeURIComponent(r.road.routeId)}&ind=${worst}`,
                          );
                        }}
                      >
                        {Icons.pin}Show on map
                      </button>
                    </td>
                  </tr>
                ))}
                {!data.loading && poorRows.length === 0 && (
                  <tr>
                    <td colSpan={19} className="placeholder">
                      No road is Poor on any metric.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          <p className="muted-note">
            PCI and IRI cells show the road's average, coloured by its class (a
            road with paved and unpaved sections takes the PCI class covering
            the most length). The distress columns show the status covering the
            most length. "Poor" includes Very Poor for PCI.
          </p>
        </section>

        <section className="card table-card">
          <h3>By road</h3>
          <div className="table-scroll">
            <table className="data">
              <thead>
                <tr>
                  <th>Road</th>
                  <th>Class</th>
                  <th className="num">Paved (km)</th>
                  <th className="num">
                    Avg PCI <WeightedTip />
                  </th>
                  <th className="num">
                    Avg IRI <WeightedTip />
                  </th>
                  <th>Poor length</th>
                </tr>
              </thead>
              <tbody>
                {roads.map((r) => {
                  const poor = totalKm(
                    r.sections.filter((s) => isPoor(sectionPciCat(s, policy))),
                  );
                  const avg = wavg(r.sections, (s) => s.pci);
                  return (
                    <tr key={r.routeId} style={{ cursor: "default" }}>
                      <td className="mono">{r.routeId}</td>
                      <td>{r.category}</td>
                      <td className="num">{fmt(r.lengthKm, 1)}</td>
                      <td className="num">
                        <span
                          className="dot"
                          style={{ background: roadColour(r.sections) }}
                        />
                        {fmt(avg, 1)}
                      </td>
                      <td className="num">
                        {fmt(
                          wavg(r.sections, (s) => s.iri),
                          1,
                        )}
                      </td>
                      <td>
                        <div className="bar-cell">
                          <div className="bar-track">
                            <div
                              style={{
                                width: `${r.lengthKm ? (poor / r.lengthKm) * 100 : 0}%`,
                                background: CAT_COLOURS[CAT.poor],
                              }}
                            />
                          </div>
                          <span>{fmt(poor, 1)} km</span>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>

        <section className="card table-card">
          <div className="card-head">
            <h3>Worst sections</h3>
            <span className="muted-note" style={{ margin: 0 }}>
              Lowest PCI first
            </span>
          </div>
          <div className="table-scroll">
            <table className="data">
              <thead>
                <tr>
                  <th>#</th>
                  <th>Road</th>
                  <th>From to</th>
                  <th className="num">Length (km)</th>
                  <th>PCI</th>
                  <th className="num">IRI</th>
                  <th>Cracking</th>
                  <th>Suggested measure</th>
                </tr>
              </thead>
              <tbody>
                {worst.map((s, i) => {
                  const c = sectionPciCat(s, policy);
                  const m = measureFor(s, policy);
                  return (
                    <tr key={s.id} style={{ cursor: "default" }}>
                      <td>{i + 1}</td>
                      <td className="mono">{s.routeId}</td>
                      <td className="mono">{range(s.from, s.to)}</td>
                      <td className="num">{fmt(s.lengthKm, 2)}</td>
                      <td>
                        <CatPill cat={c} text={fmt(s.pci)} />
                      </td>
                      <td className="num">{fmt(s.iri, 1)}</td>
                      <td>{s.distress.cracking ?? "—"}</td>
                      <td>{m ? MEASURE_LABEL[m] : "—"}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>

        <section className="card">
          <h3>Performance indicators</h3>
          <dl className="calc">
            <div>
              <dt>Share of network in Good or Excellent condition</dt>
              <dd>{pctOf(goodKm)}%</dd>
            </div>
            <div>
              <dt>Share of network in Poor or Very Poor condition</dt>
              <dd>{pctOf(poorKm)}%</dd>
            </div>
            <div>
              <dt>Length needing rehabilitation</dt>
              <dd>{fmt(poorKm, 1)} km</dd>
            </div>
            <div>
              <dt>Length needing resurfacing</dt>
              <dd>{fmt(kmBy[CAT.fair], 1)} km</dd>
            </div>
          </dl>
        </section>

        <GoTo
          links={[
            { to: "/needs", label: "See the resulting needs", primary: true },
            { to: "/", label: "Back to the condition map" },
          ]}
        />
      </div>
    </main>
  );
}
