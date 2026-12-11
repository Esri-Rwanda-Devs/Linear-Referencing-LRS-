/** Client for the FastAPI HDM-4 priority service (proxied at /api/hdm4 in Vite). */

const base = () =>
  String(import.meta.env.VITE_HDM4_API_URL || "/api/hdm4").replace(/\/$/, "");

export interface HdmRoadInput {
  route_id: string;
  route_name?: string | null;
  category?: string | null;
  length_km: number;
  pci?: number | null;
  iri?: number | null;
  vc?: number | null;
  surface?: "paved" | "unpaved";
  family?: "asphalt" | "dressing";
  sections?: number;
}

export interface HdmRates {
  reseal: number;
  overlay: number;
  rehab: number;
}

export interface HdmPriorityRequest {
  budget_rwf_m: number;
  roads: HdmRoadInput[];
  rates?: HdmRates;
  include_routine?: boolean;
}

export interface HdmScore {
  pci_urgency: number;
  iri_urgency: number;
  vc_urgency: number;
  priority: number;
}

export interface HdmRoadResult {
  rank: number;
  route_id: string;
  route_name: string | null;
  category: string | null;
  length_km: number;
  pci: number | null;
  iri: number | null;
  vc: number | null;
  measure: "routine" | "reseal" | "overlay" | "rehab";
  measure_label: string;
  cost_rwf_m: number;
  funded: boolean;
  score: HdmScore;
  reasons: string[];
  value_per_rwf?: number;
}

export interface CostLineDto {
  measure: HdmRoadResult["measure"];
  measure_label: string;
  rate_rwf_m_per_km: number;
  roads: number;
  length_km: number;
  cost_rwf_m: number;
  funded_roads: number;
  funded_length_km: number;
  funded_cost_rwf_m: number;
}

export interface HdmFundingPlan {
  costs: CostLineDto[];
  impact: {
    years: number;
    length_km: number;
    now: { pci: number | null; poor_km: number };
    do_nothing: { pci: number | null; poor_km: number };
    with_programme: { pci: number | null; poor_km: number };
  };
  report: {
    title: string;
    budget_rwf_m: number;
    works_need_rwf_m: number;
    allocated_rwf_m: number;
    unfunded_rwf_m: number;
    narrative: string;
  };
}

export interface HdmPriorityResponse {
  summary: {
    budget_rwf_m: number;
    spent_rwf_m: number;
    remaining_rwf_m: number;
    funded_roads: number;
    deferred_roads: number;
    funded_km: number;
    deferred_km: number;
    backlog_rwf_m: number;
  };
  funded: HdmRoadResult[];
  deferred: HdmRoadResult[];
  plan?: HdmFundingPlan;
  note: string;
}

export class HdmApiError extends Error {}

export async function runPriorityAnalysis(
  body: HdmPriorityRequest,
): Promise<HdmPriorityResponse> {
  let res: Response;
  try {
    res = await fetch(`${base()}/priority`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
  } catch {
    throw new HdmApiError(
      "Could not reach the HDM-4 service. Start it with: cd services/hdm4 && uvicorn app.main:app --reload --port 8001",
    );
  }
  if (!res.ok) {
    let detail = `HDM-4 API error (${res.status})`;
    try {
      const j = (await res.json()) as { detail?: string | { msg?: string }[] };
      if (typeof j.detail === "string") detail = j.detail;
      else if (Array.isArray(j.detail))
        detail = j.detail.map((d) => d.msg ?? JSON.stringify(d)).join("; ");
    } catch {
      /* keep default */
    }
    throw new HdmApiError(detail);
  }
  return (await res.json()) as HdmPriorityResponse;
}

export async function hdmHealth(): Promise<boolean> {
  try {
    const res = await fetch(`${base()}/health`);
    return res.ok;
  } catch {
    return false;
  }
}
