/** Budget lines, five-year impact, and the funding-request text for one HDM-4 packing. */

import type { Policy } from "../config/pavement";
import type { HdmRoadResult } from "./hdmApi";

const POOR_PCI = 40;
const MEASURES = ["reseal", "overlay", "rehab"] as const;

export interface CostLine {
  measure: (typeof MEASURES)[number];
  label: string;
  rate: number;
  roads: number;
  lengthKm: number;
  cost: number;
  fundedRoads: number;
  fundedKm: number;
  fundedCost: number;
}

export interface Snapshot {
  pci: number | null;
  poorKm: number;
}

export interface FundingPlan {
  costs: CostLine[];
  years: number;
  lengthKm: number;
  now: Snapshot;
  doNothing: Snapshot;
  withProgramme: Snapshot;
  pciGain: number | null;
  poorKmAvoided: number;
  need: number;
  narrative: string;
}

function weighted(pairs: { pci: number; km: number }[]) {
  const km = pairs.reduce((t, p) => t + p.km, 0);
  if (km <= 0) return null;
  return pairs.reduce((t, p) => t + p.pci * p.km, 0) / km;
}

function poorKm(pairs: { pci: number; km: number }[]) {
  return pairs.filter((p) => p.pci < POOR_PCI).reduce((t, p) => t + p.km, 0);
}

function snap(pairs: { pci: number; km: number }[]): Snapshot {
  const pci = weighted(pairs);
  return { pci: pci == null ? null : Math.round(pci * 10) / 10, poorKm: Math.round(poorKm(pairs) * 100) / 100 };
}

function endPci(start: number, loss: number, years: number) {
  return Math.max(0, start - loss * years);
}

export function fundingPlan(
  rows: HdmRoadResult[],
  policy: Policy,
  budget: number,
  familyOf: (routeId: string) => "asphalt" | "dressing",
  years = 5,
): FundingPlan {
  const costs: CostLine[] = MEASURES.map((measure) => {
    const group = rows.filter((r) => r.measure === measure);
    const funded = group.filter((r) => r.funded);
    return {
      measure,
      label: measure === "reseal" ? "Reseal (surface dressing)" : measure === "overlay" ? "Asphalt overlay" : "Rehabilitation",
      rate: policy.rate[measure],
      roads: group.length,
      lengthKm: group.reduce((t, r) => t + r.length_km, 0),
      cost: group.reduce((t, r) => t + r.cost_rwf_m, 0),
      fundedRoads: funded.length,
      fundedKm: funded.reduce((t, r) => t + r.length_km, 0),
      fundedCost: funded.reduce((t, r) => t + r.cost_rwf_m, 0),
    };
  });
  const now: { pci: number; km: number }[] = [];
  const nothing: { pci: number; km: number }[] = [];
  const programme: { pci: number; km: number }[] = [];
  for (const row of rows) {
    if (row.pci == null) continue;
    const loss = policy.loss[familyOf(row.route_id)] ?? policy.loss.asphalt;
    now.push({ pci: row.pci, km: row.length_km });
    nothing.push({ pci: endPci(row.pci, loss, years), km: row.length_km });
    const treated = row.funded && (row.measure === "reseal" || row.measure === "overlay" || row.measure === "rehab");
    const start = treated ? policy.after[row.measure] : row.pci;
    programme.push({ pci: endPci(start, loss, years), km: row.length_km });
  }
  const current = snap(now);
  const doNothing = snap(nothing);
  const withProgramme = snap(programme);
  const pciGain = current.pci != null && withProgramme.pci != null && doNothing.pci != null
    ? Math.round((withProgramme.pci - doNothing.pci) * 10) / 10
    : null;
  const poorKmAvoided = Math.round((doNothing.poorKm - withProgramme.poorKm) * 100) / 100;
  const need = costs.reduce((t, line) => t + line.cost, 0);
  const allocated = costs.reduce((t, line) => t + line.fundedCost, 0);
  const fundedKm = costs.reduce((t, line) => t + line.fundedKm, 0);
  const fundedRoads = costs.reduce((t, line) => t + line.fundedRoads, 0);
  const gain = pciGain == null ? "." : `, a gain of ${pciGain} PCI points.`;
  const narrative =
    `A budget of ${budget.toLocaleString("en-US")} RWF million allocates ${allocated.toLocaleString("en-US", { maximumFractionDigits: 2 })} to ${fundedRoads} roads (${fundedKm.toLocaleString("en-US", { maximumFractionDigits: 2 })} km). ` +
    `The works identified need ${need.toLocaleString("en-US", { maximumFractionDigits: 2 })} RWF million. ` +
    `After ${years} years the funded programme holds average PCI at ${withProgramme.pci ?? "—"} against ${doNothing.pci ?? "—"} if those roads receive no capital works${gain} ` +
    `It avoids ${poorKmAvoided.toLocaleString("en-US")} km falling below PCI ${POOR_PCI}.`;
  return {
    costs,
    years,
    lengthKm: rows.reduce((t, r) => t + r.length_km, 0),
    now: current,
    doNothing,
    withProgramme,
    pciGain,
    poorKmAvoided,
    need,
    narrative,
  };
}
