export const PORTAL = "https://gh.space.gov.rw/portal";
export const LRS =
  "https://gh.space.gov.rw/server/rest/services/Road_Asset_LRS/FeatureServer";
export const ROAD =
  "https://gh.space.gov.rw/server/rest/services/Road/FeatureServer";
export const WATER =
  "https://gh.space.gov.rw/server/rest/services/Water/FeatureServer";
export const ADMIN =
  "https://gh.space.gov.rw/server/rest/services/Admin_Boundaries/FeatureServer";
export const VILLAGE_BOUNDARY =
  "https://gh.space.gov.rw/server/rest/services/Village_boundary_forest_analysis/FeatureServer/0";
export const ACCIDENTS =
  "https://gh.space.gov.rw/server/rest/services/Road_Asset_LRS/FeatureServer";
export const PAVEMENT_LAYER_ID = 10;
export const GEOCODE_URL =
  "https://esrirw.rw/server/rest/services/Reverse_Geocoding_Version9/GeocodeServer";
/** Geocode API key — set VITE_GEOCODE_KEY in `.env.local` (never commit secrets). */
export const GEOCODE_KEY = String(
  import.meta.env.VITE_GEOCODE_KEY || "",
).trim();

/** Portal roles that may create/update/delete LRS features (client gate; server must enforce too). */
export const EDIT_ROLE_PATTERN =
  /admin|publisher|editor|data[\s._-]?edit|creator|gis[\s._-]?editor/i;

export const REQUESTED_ITEM = "44f8c12876dc4751b3ec8c4116c4202f";

export const EVENT_LAYERS = [
  {
    id: "bus",
    group: "POI",
    layerId: 0,
    service: "road",
    title: "Bus stops",
    kind: "point",
    shape: "triangle",
    color: "#2f6fed",
    labelFields: ["bus_stop_name", "name"],
  },
  {
    id: "signs",
    group: "POI",
    layerId: 12,
    service: "road",
    title: "Road signs",
    kind: "point",
    shape: "diamond",
    color: "#7a4e2d",
    labelFields: ["road_signs_type", "trajectory"],
  },
  {
    id: "bridges",
    group: "LOC",
    layerId: 2,
    service: "road",
    title: "Bridges",
    kind: "point",
    shape: "x",
    color: "#ff2d6a",
    labelFields: ["name", "ref"],
  },
  {
    id: "junctions",
    group: "LOC",
    layerId: 11,
    service: "road",
    title: "Junctions",
    kind: "point",
    shape: "plus",
    color: "#c45512",
    labelFields: ["highway", "ref"],
  },
  {
    id: "lights",
    group: "LOC",
    layerId: 15,
    service: "road",
    title: "Street lights",
    kind: "point",
    shape: "triangle",
    color: "#1f8a4c",
    labelFields: ["syb_name", "so_name", "f_class"],
  },
  {
    id: "culverts",
    group: "LOC",
    layerId: 1,
    service: "road",
    title: "Culverts",
    kind: "point",
    shape: "tick",
    color: "#d97706",
    labelFields: ["name", "type", "type2"],
  },
  {
    id: "ped",
    group: "LOC",
    layerId: 10,
    service: "road",
    title: "Pedestrian bridges",
    kind: "point",
    shape: "diamond",
    color: "#0f766e",
    labelFields: ["name", "fclass"],
  },
  {
    id: "manholes",
    group: "LOC",
    layerId: 6,
    service: "road",
    title: "Manholes",
    kind: "point",
    shape: "circle",
    color: "#4b5563",
    labelFields: ["name", "type"],
  },
  {
    id: "tanks",
    group: "UTL",
    layerId: 3,
    service: "water",
    title: "Water tanks",
    kind: "point",
    shape: "square",
    color: "#0369a1",
    labelFields: ["assetname", "description", "muid"],
  },
  {
    id: "pipes",
    group: "UTL",
    layerId: 2,
    service: "water",
    title: "Water pipes",
    kind: "line",
    shape: "bar",
    color: "#0284c7",
    labelFields: ["streetname", "material", "assetname", "description"],
  },
];

export const GROUPS = [
  { id: "NET", label: "NET", hint: "Road network", color: "#0f766e" },
  {
    id: "POI",
    label: "Point assets",
    hint: "Points Assets",
    color: "#e11d48",
  },
  {
    id: "ATT",
    label: "Line Events",
    hint: "Pavement, carriageway, speed, drainage",
    color: "#7c3aed",
  },
];

export const groupLabel = (id) =>
  GROUPS.find((group) => group.id === id)?.label || id;

/** Default-on overview points: KM stones, Bridge, Culvert, Camera, Accidents. */
export const OVERVIEW_DEFAULT_POINTS = [7, 2, 25, 20, 19];

export const LRS_LAYER_DEFS = [
  {
    id: 1,
    title: "Road Network",
    group: "NET",
    kind: "line",
    route: true,
    shape: "bar",
    color: [186, 198, 210, 0.95],
    width: 1.6,
    swatch: "#38bdf8",
  },
  {
    id: 10,
    title: "Pavement",
    group: "ATT",
    kind: "line",
    shape: "bar",
    color: [251, 146, 60, 0.9],
    width: 4,
    swatch: "#fb923c",
  },
  {
    id: 3,
    title: "Carriageway",
    group: "ATT",
    kind: "line",
    shape: "bar",
    color: [217, 119, 87, 0.95],
    width: 4,
    swatch: "#d97757",
  },
  {
    id: 14,
    title: "Speed Limit",
    group: "ATT",
    kind: "line",
    shape: "bar",
    color: [74, 222, 128, 0.95],
    width: 2.5,
    swatch: "#4ade80",
  },
  {
    id: 6,
    title: "Drainage",
    group: "ATT",
    kind: "line",
    shape: "bar",
    color: [34, 211, 238, 0.9],
    width: 2,
    swatch: "#22d3ee",
  },
  {
    id: 7,
    title: "KM Stones",
    group: "POI",
    kind: "point",
    shape: "milestone",
    color: [219, 39, 119, 0.95],
    swatch: "#db2777",
  },
  {
    id: 2,
    title: "Bridges",
    group: "POI",
    kind: "point",
    shape: "bridge",
    color: [255, 45, 106, 0.95],
    swatch: "#ff2d6a",
  },
  {
    id: 25,
    title: "Culverts",
    group: "POI",
    kind: "point",
    shape: "culvert",
    color: [234, 88, 12, 0.95],
    swatch: "#ea580c",
  },
  {
    id: 20,
    service: ACCIDENTS,
    title: "Cameras",
    group: "POI",
    kind: "point",
    shape: "camera",
    color: [8, 145, 178, 0.95],
    swatch: "#0891b2",
    snap: true,
  },
  {
    id: 19,
    service: ACCIDENTS,
    title: "Accidents",
    group: "POI",
    kind: "point",
    shape: "accident",
    color: [220, 38, 38, 0.95],
    swatch: "#dc2626",
    showAll: true,
    snap: true,
    readOnly: true,
  },
  {
    id: 11,
    title: "Point Assets",
    group: "POI",
    kind: "point",
    shape: "circle",
    color: [37, 99, 235, 0.95],
    swatch: "#2563eb",
  },
  {
    id: 16,
    title: "Traffic Station",
    group: "POI",
    kind: "point",
    shape: "traffic",
    color: [180, 83, 9, 0.95],
    swatch: "#b45309",
    snap: true,
    readOnly: true,
  },
  {
    id: 8,
    title: "LV Supports",
    group: "POI",
    kind: "point",
    shape: "pole",
    color: [22, 163, 74, 0.95],
    swatch: "#16a34a",
  },
  {
    id: 9,
    title: "MV Supports",
    group: "POI",
    kind: "point",
    shape: "mv",
    color: [14, 116, 144, 0.95],
    swatch: "#0e7490",
  },
  {
    id: 17,
    title: "Transformers",
    group: "POI",
    kind: "point",
    shape: "transformer",
    color: [192, 38, 211, 0.95],
    swatch: "#c026d3",
  },
];

/** Hosted district cadastral layers. Each service is `{name}/FeatureServer/0`. */
export const PARCELS_ROOT =
  "https://services7.arcgis.com/htgaiKX6RV2DDGgK/ArcGIS/rest/services";
export const PARCEL_MIN_SCALE = 80000;
export const PARCEL_SERVICES = [
  "Bugesera_Parcels",
  "Burera_Parcels",
  "Gakenke_Parcels",
  "Gatsibo_Parcels",
  "Gicumbi_Parcels",
  "Gisagara_Parcels",
  "Huye_Parcels",
  "Kamonyi_Parcels",
  "Karongi_Parcels",
  "Kayonza_Parcels",
  "Kigali_Parcels",
  "Kirehe_Parcels",
  "Muhanga_Parcels",
  "Ngoma_Parcels",
  "Ngororero_Parcels",
  "Nyabihu_Parcels",
  "Nyagatare_Parcels",
  "Nyamagabe_Parcels",
  "Nyamasheke_Parcels",
  "Nyanza_Parcels",
  "Nyaruguru_Parcels",
  "Rubavu_Parcels",
  "Ruhango_Parcels",
  "Rulindo_Parcels",
  "Rusizi_Parcels",
  "Rutsiro_Parcels",
  "Rwamagana_Parcels",
];

/** Chart / map colours per attribute value (case-insensitive keys). */
export const VALUE_COLORS = {
  19: {
    field: "severity",
    colors: { fatal: "#7f1d1d", serious: "#dc2626", minor: "#f59e0b" },
  },
  14: {
    field: "maxspeed",
    colors: { 0: "#E2E8F010", 40: "#B3E0C8", 60: "#E7E774", 80: "#A5A7F2" },
  },
  3: {
    field: "lane_type",
    // Road-map style: 4 = salmon, 2 = tan, I = pale yellow. Soft fills with a
    // darker casing of the same hue; widths step down 4 → 2 → I.
    colors: {
      "four lane divided": "#E8A48E",
      "four lane divided carriageway": "#E8A48E",
      "two lane": "#F2D29B",
      "intermediate lane": "#F4F5B8",
    },
    borders: {
      "four lane divided": "#C0583A",
      "four lane divided carriageway": "#C0583A",
      "two lane": "#A87A1E",
      "intermediate lane": "#8A9420",
    },
    widths: {
      "four lane divided": 7,
      "four lane divided carriageway": 7,
      "two lane": 4.6,
      "intermediate lane": 3,
    },
  },
  10: {
    field: "pavement_category",
    colors: { paved: "#000000", unpaved: "#F0BEA5" },
  },
  6: {
    field: "drainage_type_lhs",
    colors: {
      "no drain": "#F7634F",
      unlined: "#D7C29E",
      "surface lined": "#9FEB1C",
      "fully lined": "#002673",
    },
  },
};

/**
 * Which accidents count toward the red (>15) / yellow (5–15) 1 km sections and
 * segment accident counts: only those from the last N days, or 0 for all dates.
 */
export const ACCIDENT_WINDOW_DAYS = 0;

/** Short label for the accident counting window, e.g. "all dates" or "last 30 days". */
export const ACCIDENT_WINDOW_LABEL =
  ACCIDENT_WINDOW_DAYS > 0 ? `last ${ACCIDENT_WINDOW_DAYS} days` : "all dates";

/**
 * RLRS strip chart and map: shade of a *paved* pavement segment by its pavement
 * type (falls back to surface type). Asphalt / bituminous = solid black,
 * concrete = near-gray so it stands apart. Anything else paved keeps
 * VALUE_COLORS[10].colors.paved.
 */
export const PAVED_TYPE_SHADES = [
  { key: "paved concrete", match: /concrete|cement|jrcp/i, color: "#7c8088" },
  { key: "paved asphalt", match: /asphalt|bitum/i, color: "#000000" },
];

/** Drainage analysis: type (LHS+RHS) or condition (LHS+RHS). */
export const DRAINAGE_FIELDS = {
  type: {
    label: "Type",
    lhs: ["drainage_type_lhs", "drain_type_lhs"],
    rhs: ["drainage_type_rhs", "drain_type_rhs"],
    colors: {
      "no drain": "#F7634F",
      unlined: "#D7C29E",
      "surface lined": "#9FEB1C",
      "fully lined": "#002673",
    },
  },
  condition: {
    label: "Condition",
    lhs: [
      "drainage_condition_lhs",
      "drain_condition_lhs",
      "condition_lhs",
      "drainage_cond_lhs",
    ],
    rhs: [
      "drainage_condition_rhs",
      "drain_condition_rhs",
      "condition_rhs",
      "drainage_cond_rhs",
    ],
    colors: {
      "very poor": "#7f1d1d",
      poor: "#ea580c",
      fair: "#eab308",
      good: "#16a34a",
      excellent: "#22c55e",
      blocked: "#7f1d1d",
      damaged: "#ea580c",
      "needs cleaning": "#f59e0b",
      clean: "#22c55e",
    },
  },
};

/** Paved / unpaved collapse used by paved-band analysis (not shown as a chip). */
export const PAVEMENT_CATEGORY = {
  field: "pavement_category",
  colors: { paved: "#000000", unpaved: "#F0BEA5" },
};

/** Overview pavement analysis dimensions (Category removed — use Paved band). */
export const PAVEMENT_FIELDS = {
  pavement_type: {
    field: "pavement_type",
    label: "Type",
    colors: {
      "asphalt mix on asphalt base": "#1e293b",
      asphalt: "#1e293b",
      earth: "#a16207",
      "no data": "#94a3b8",
      "jointed reinforced concrete pavement": "#64748b",
    },
  },
  surface_type: {
    field: "surface_type",
    label: "Surface",
    colors: {
      unseal: "#d6d3d1",
      "cement concrete": "#94a3b8",
      bituminous: "#1e293b",
      "no data": "#cbd5e1",
    },
  },
  pci: {
    field: "pci_range",
    /** Numeric PCI used for the length-weighted road average. */
    numericField: "pci_value",
    label: "PCI",
    colors: {
      "very poor": "#7f1d1d",
      poor: "#ea580c",
      fair: "#eab308",
      good: "#a3e635",
      excellent: "#16a34a",
      "no data": "#94a3b8",
    },
  },
  iri: {
    field: "roughness_range",
    /** Numeric IRI (m/km) used for the length-weighted road average. */
    numericField: "roughness",
    label: "IRI",
    // Range labels vary; unlisted values are coloured by their IRI numbers.
    colors: {
      good: "#16a34a",
      fair: "#eab308",
      poor: "#ea580c",
      "very poor": "#7f1d1d",
      "no data": "#94a3b8",
    },
  },
  paved_band: {
    field: "pavement_category",
    label: "Paved band",
    colors: {
      unpaved: "#F0BEA5",
      "partially paved": "#fb923c",
      "fully paved": "#000000",
    },
  },
};

/** Pavement analysis chips (Overview and PMS), in display order. */
export const OVERVIEW_PAVEMENT_FIELDS = [
  "pavement_type",
  "surface_type",
  "pci",
  "iri",
  "paved_band",
];

/**
 * PCI classes. A road's PCI is the length-weighted average of its segments
 * (sum of PCI × segment length / road length); the lower bounds depend on
 * whether the road is mostly paved or unpaved.
 */
export const PCI_CLASSES = [
  {
    id: "excellent",
    label: "Excellent",
    paved: 90,
    unpaved: 75,
    color: "#16a34a",
  },
  { id: "good", label: "Good", paved: 80, unpaved: 50, color: "#a3e635" },
  { id: "fair", label: "Fair", paved: 40, unpaved: 25, color: "#eab308" },
  { id: "poor", label: "Poor", paved: 20, unpaved: 15, color: "#ea580c" },
  {
    id: "very poor",
    label: "Very Poor",
    paved: 0,
    unpaved: 0,
    color: "#7f1d1d",
  },
];

/**
 * IRI classes (m/km). Lower roughness is better, so each class has an upper
 * bound: a road is in the first class whose bound its IRI does not exceed.
 * A road's IRI is the length-weighted average of its segments, like PCI.
 * NOTE: placeholder bounds — replace with the agreed RTDA ranges.
 */
export const IRI_CLASSES = [
  {
    id: "excellent",
    label: "Excellent",
    paved: 2,
    unpaved: 4,
    color: "#16a34a",
  },
  { id: "good", label: "Good", paved: 4, unpaved: 8, color: "#a3e635" },
  { id: "fair", label: "Fair", paved: 6, unpaved: 12, color: "#eab308" },
  { id: "poor", label: "Poor", paved: 10, unpaved: 16, color: "#ea580c" },
  {
    id: "very poor",
    label: "Very Poor",
    paved: Infinity,
    unpaved: Infinity,
    color: "#7f1d1d",
  },
];

/** Share above this % counts as "Fully …" (paved band and other line events). */
export const FULLY_BAND_PCT = 90;

export const RWANDA_EXTENT = {
  xmin: 3195067.83,
  ymin: -303309.38,
  xmax: 3447434.79,
  ymax: -110720.38,
  spatialReference: { wkid: 102100 },
};

export const TEMPLATES = [
  "Bridge repair",
  "Resurfacing",
  "Drainage works",
  "Street lighting",
  "Water pipe relocation",
  "Junction improvement",
];

export const SNAP_METERS = 80;
/** A building this close to the reserve, even if it does not overlap, is affected. */
export const BUILDING_AFFECT_METERS = 2;
export const WINDOW_KM = 2;
/** Land inside the reserve, per square metre of parcel overlap. Sample rural rate. */
export const PARCEL_RATE_RWF = 800;
/** Sample urban (urban) land rate. The budgeting screen chooses urban or rural. */
export const URBAN_PARCEL_RATE_RWF = 8000;
/** Building footprint inside the reserve, per square metre. Editable in the budgeting panel. */
export const BUILDING_RATE_RWF = 15000;
/** Disturbance compensation, as a percent of land plus building cost. */
export const COMPENSATION_PERCENT = 5;

/** Village land reference prices (RWF per m²). RRMS charges each parcel the `maximum` of the village it sits in. */
export const LAND_PRICE_URL =
  "https://gh.space.gov.rw/server/rest/services/land_reference_prices/FeatureServer/4";

/** RRMS buildings come only from this footprint layer. An area with no features here is not analysed for buildings. */
export const BUILDING_FOOTPRINT_URL =
  "https://gh.space.gov.rw/server/rest/services/KiyovuBuildingFootprint/FeatureServer/4";
