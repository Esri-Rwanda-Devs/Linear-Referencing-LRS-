import { corridorRing } from "../cost/utils/corridor";
import { apiJson } from "../auth/session";

const root = "/api/rrms";

export function isUuid(value) {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
    String(value || ""),
  );
}

function closeRing(ring) {
  if (!Array.isArray(ring) || ring.length < 3) return [];
  const first = ring[0];
  const last = ring[ring.length - 1];
  if (first && last && first[0] === last[0] && first[1] === last[1]) return ring;
  return [...ring, [first[0], first[1]]];
}

function asPolygon(ring) {
  const closed = closeRing(ring);
  if (closed.length < 4) return null;
  return { type: "Polygon", coordinates: [closed] };
}

function numberOrNull(value) {
  if (value == null || value === "") return null;
  const amount = Number(String(value).replace(/,/g, ""));
  return Number.isFinite(amount) ? amount : null;
}

function parcelToUi(parcel) {
  const ring =
    parcel.geom?.type === "Polygon" ? parcel.geom.coordinates?.[0] : parcel.ring || null;
  const row = {
    key: parcel.parcel_key || parcel.key,
    scenarioParcelId: parcel.scenario_parcel_id || parcel.id,
    upi: parcel.upi || "",
    parcelNumber: parcel.parcel_number || parcel.parcelNumber || "",
    district: parcel.district || "",
    sector: parcel.sector || "",
    cell: parcel.cell || "",
    village: parcel.village || "",
    priceVillage: parcel.price_village || parcel.priceVillage || "",
    recordedSize: parcel.recorded_size_sqm ?? parcel.recordedSize ?? "",
    sqm: Number(parcel.affected_sqm ?? parcel.sqm) || 0,
    distanceM: parcel.distance_m ?? parcel.distanceM ?? null,
    priceSqm: parcel.land_price_sqm ?? parcel.priceSqm ?? null,
    rate: parcel.land_price_sqm ?? parcel.rate ?? null,
    rateSource: Number(parcel.land_price_sqm ?? parcel.priceSqm) > 0 ? "village" : "none",
    cost: Number(parcel.estimated_cost_rwf ?? parcel.cost) || 0,
    ring,
    status: parcel.current_status || parcel.status || "Identified",
    ownerName: parcel.owner_name || "",
    ownerPhone: parcel.owner_phone || "",
  };
  if (Array.isArray(parcel.proofs)) {
    row.proofs = parcel.proofs.map((proof) => ({
      id: proof.id,
      name: proof.file_name || proof.name,
      mime: proof.mime_type || proof.mime,
      size: proof.size_bytes || proof.size || 0,
      status: proof.status_stage || proof.status || "",
      url: proof.url || "",
    }));
  }
  return row;
}

function buildingToUi(building) {
  const ring =
    building.geom?.type === "Polygon" ? building.geom.coordinates?.[0] : building.ring || null;
  return {
    key: building.building_key || building.key,
    upi: building.upi || "",
    name: building.name || "",
    use: building.use_type || building.use || "",
    footprint: building.footprint_sqm ?? building.footprint ?? null,
    sqm: Number(building.affected_sqm ?? building.sqm) || 0,
    cost: Number(building.estimated_cost_rwf ?? building.cost) || 0,
    ring,
    parcelKey: building.parcel_key || building.parcelKey || "",
  };
}

function riverToUi(river) {
  const path =
    river.geom?.type === "LineString" ? river.geom.coordinates : river.path || null;
  return {
    key: river.id || river.key,
    name: river.river_name || river.name || "River",
    path,
  };
}

export function scenarioToUi(scenario) {
  const vertices = scenario.alignment?.coordinates || scenario.vertices || [];
  const parcels = (scenario.parcels || []).map(parcelToUi);
  const buildings = (scenario.buildings || []).map(buildingToUi);
  const rivers = (scenario.rivers || []).map(riverToUi);
  const hasDetail = Boolean(scenario.alignment || scenario.parcels);
  return {
    id: scenario.id,
    label: scenario.label,
    preferred: Boolean(scenario.is_preferred ?? scenario.preferred),
    legal: scenario.legal_status || scenario.legal || "Proposed",
    width: scenario.width_m || scenario.width || 20,
    vertices,
    report: {
      widthM: scenario.width_m || scenario.width || 20,
      lengthM: Number(scenario.length_m ?? scenario.report?.lengthM) || 0,
      corridorSqm: Number(scenario.corridor_sqm ?? scenario.report?.corridorSqm) || 0,
      landCost: Number(scenario.land_cost_rwf ?? scenario.report?.landCost) || 0,
      buildingCost: Number(scenario.building_cost_rwf ?? scenario.report?.buildingCost) || 0,
      disturbance: Number(scenario.disturbance_rwf ?? scenario.report?.disturbance) || 0,
      contingency: Number(scenario.contingency_rwf ?? scenario.report?.contingency) || 0,
      totalCost: Number(scenario.total_cost_rwf ?? scenario.report?.totalCost) || 0,
      landRate: Number(scenario.land_rate_rwf) || 0,
      buildingRate: Number(scenario.building_rate_rwf) || 0,
      compensationPct: Number(scenario.disturbance_pct) || 0,
      contingencyPct: Number(scenario.contingency_pct) || 0,
      parcels: hasDetail ? parcels : scenario.report?.parcels || [],
      buildings: hasDetail ? buildings : scenario.report?.buildings || [],
      rivers: hasDetail ? rivers : scenario.report?.rivers || [],
      parcelCount: scenario.parcel_count ?? parcels.length,
      buildingCount: scenario.building_count ?? buildings.length,
      riverCount: scenario.river_count ?? rivers.length,
      priceBasis: "village",
      villagePriced: parcels.filter((parcel) => Number(parcel.priceSqm) > 0).length,
    },
  };
}

export function projectToUi(project) {
  return {
    id: project.id,
    name: project.name,
    note: project.note || "",
    routeId: project.route_id || "",
    scenarios: (project.scenarios || []).map(scenarioToUi),
  };
}

export function buildScenarioBody({ label, vertices, width, report, legal, preferred }) {
  const widthM = Number(width);
  if (![20, 30, 40, 60].includes(widthM)) {
    throw new Error("Reserve width must be 20, 30, 40, or 60 metres.");
  }
  const ring = closeRing(corridorRing(vertices, widthM));
  return {
    label,
    is_preferred: Boolean(preferred),
    legal_status: legal || "Proposed",
    width_m: widthM,
    alignment: {
      type: "LineString",
      coordinates: (vertices || []).map((point) => [point[0], point[1]]),
    },
    corridor: { type: "Polygon", coordinates: [ring] },
    rates: {
      land_rate_rwf: Number(report?.landRate) || 0,
      building_rate_rwf: Number(report?.buildingRate) || 0,
      disturbance_pct: Number(report?.compensationPct) || 0,
      contingency_pct: Number(report?.contingencyPct) || 0,
    },
    length_m: Number(report?.lengthM) || 0,
    corridor_sqm: Number(report?.corridorSqm) || 0,
    parcels: (report?.parcels || []).map((parcel) => ({
      parcel_key: String(parcel.key || parcel.upi || "parcel"),
      upi: parcel.upi || null,
      parcel_number: parcel.parcelNumber ? String(parcel.parcelNumber) : null,
      district: parcel.district || null,
      sector: parcel.sector || null,
      cell: parcel.cell || null,
      village: parcel.village || null,
      price_village: parcel.priceVillage || null,
      recorded_size_sqm: numberOrNull(parcel.recordedSize),
      affected_sqm: Number(parcel.sqm) || 0,
      distance_m: numberOrNull(parcel.distanceM),
      land_price_sqm: numberOrNull(parcel.priceSqm),
      geom: asPolygon(parcel.ring),
    })),
    buildings: (report?.buildings || []).map((building) => ({
      building_key: String(building.key),
      parcel_key: building.parcelKey || null,
      upi: building.upi || null,
      name: building.name || null,
      use_type: building.use || null,
      footprint_sqm: numberOrNull(building.footprint),
      affected_sqm: Number(building.sqm) || 0,
      geom: asPolygon(building.hitRing || building.ring),
    })),
    rivers: (report?.rivers || []).map((river) => ({
      river_name: river.name || "River",
      geom:
        river.path?.length > 1
          ? { type: "LineString", coordinates: river.path }
          : null,
    })),
  };
}

export function upsertScenario(projects, projectId, scenario) {
  return projects.map((project) => {
    if (project.id !== projectId) return project;
    const scenarios = project.scenarios || [];
    const exists = scenarios.some((item) => item.id === scenario.id);
    return {
      ...project,
      scenarios: exists
        ? scenarios.map((item) => (item.id === scenario.id ? scenario : item))
        : [...scenarios, scenario],
    };
  });
}

export function dropScenario(projects, projectId, scenarioId) {
  return projects.map((project) =>
    project.id !== projectId
      ? project
      : {
          ...project,
          scenarios: (project.scenarios || []).filter((item) => item.id !== scenarioId),
        },
  );
}

export function withParcel(projects, parcelKey, saved) {
  const next = parcelToUi(saved);
  return projects.map((project) => ({
    ...project,
    scenarios: (project.scenarios || []).map((scenario) => {
      const parcels = scenario.report?.parcels || [];
      const hit = parcels.some(
        (parcel) => parcel.key === parcelKey || parcel.scenarioParcelId === next.scenarioParcelId,
      );
      if (!hit) return scenario;
      return {
        ...scenario,
        report: {
          ...scenario.report,
          parcels: parcels.map((parcel) =>
            parcel.key === parcelKey || parcel.scenarioParcelId === next.scenarioParcelId
              ? { ...parcel, ...next, ring: next.ring || parcel.ring }
              : parcel,
          ),
        },
      };
    }),
  }));
}

export function listProjects() {
  return apiJson(`${root}/projects`);
}

export function getProject(id) {
  return apiJson(`${root}/projects/${id}`);
}

export function createProject(body) {
  return apiJson(`${root}/projects`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

export function updateProject(id, body) {
  return apiJson(`${root}/projects/${id}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

export function createScenario(projectId, body) {
  return apiJson(`${root}/projects/${projectId}/scenarios`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

export function updateScenario(id, body) {
  return apiJson(`${root}/scenarios/${id}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

export function deleteScenario(id) {
  return apiJson(`${root}/scenarios/${id}`, { method: "DELETE" });
}

export function changeStatus(parcelId, toStatus, files, comment) {
  const body = new FormData();
  body.append("to_status", toStatus);
  body.append("comment", comment || "");
  (files || []).forEach((file) => {
    if (file) body.append("files", file, file.name);
  });
  return apiJson(`${root}/parcels/${parcelId}/status`, { method: "POST", body });
}

export function deleteProof(proofId) {
  return apiJson(`${root}/proofs/${proofId}`, { method: "DELETE" });
}

export function downloadProof(proofId) {
  return apiJson(`${root}/proofs/${proofId}/download`);
}

export function activeRates() {
  return apiJson(`${root}/rates/active`);
}

export function saveRates(body) {
  return apiJson(`${root}/rates`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

export function recalculate(scenarioId) {
  return apiJson(`${root}/scenarios/${scenarioId}/recalculate`, { method: "POST" });
}

export function exportWorkbook(scenarioId) {
  return apiJson(`${root}/scenarios/${scenarioId}/export.xlsx`);
}

export function listProclamations(scenarioId) {
  return apiJson(`${root}/scenarios/${scenarioId}/proclamations`);
}

export function createProclamation(scenarioId, body) {
  return apiJson(`${root}/scenarios/${scenarioId}/proclamations`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

export function changeProclamationStatus(proclamationId, body) {
  return apiJson(`${root}/proclamations/${proclamationId}/status`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}
