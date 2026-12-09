import {
  ACCIDENT_WINDOW_DAYS,
  ADMIN,
  DRAINAGE_FIELDS,
  LRS,
  LRS_LAYER_DEFS,
  PAVEMENT_CATEGORY,
  PAVEMENT_FIELDS as PAVEMENT_FIELD_SPECS,
  PAVEMENT_LAYER_ID,
  PAVED_TYPE_SHADES,
  SNAP_METERS,
  VALUE_COLORS,
  VILLAGE_BOUNDARY,
} from "../../../config";
import {
  buildRoute,
  flattenPaths,
  haversineKm,
  lineMeasureSpan,
  locateOnRoute,
  pointAtMeasure,
  projectSegment,
  sliceVertices,
  toLonLat,
} from "../../analysis/utils/geometry";
import { authFetch } from "../../auth/session";

const ROUTE_FIELDS = [
  "routeid",
  "route_id",
  "routename",
  "route_name",
  "roadid",
  "road_id",
];
const FROM_FIELDS = [
  "frommeasure",
  "from_measure",
  "beginmeasure",
  "fromm",
  "fromkm",
  "startmeasure",
  "measure",
];
const TO_FIELDS = [
  "tomeasure",
  "to_measure",
  "endmeasure",
  "tom",
  "tokm",
  "endmeasure",
];
const CODE_FIELDS = [
  "routecode",
  "route_code",
  "roadcode",
  "road_code",
  "routename",
  "route_name",
];
const LABEL_FIELDS = [
  "accident_id",
  "name",
  "assetname",
  "km_stones",
  "eventname",
  "bridgename",
  "bridge_name",
  "culvertname",
  "stonename",
  "kmstone",
  "km_stone",
  "pointname",
  "pavementtype",
  "pavement_type",
  "draintype",
  "drainage_type_lhs",
  "carriagewaytype",
  "carriageway_type",
  "speedlimit",
  "speed_limit",
  "speed",
  "severity",
  "type",
  "assettype",
  "asset_type",
  "description",
  "remarks",
  "transformername",
  "route_name",
];
const SKIP_LABEL =
  /globalid|objectid|guid|date|created|edited|user|shape|routeid|route_id|measure|^fid$/i;
const GUID =
  /^\{?[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\}?$/i;

let session = null;
let loginRequired = false;
const USER_STORE = "rwanda-lrs-user";
const userListeners = new Set();
const loginListeners = new Set();

function setLoginRequired(value) {
  loginRequired = value;
  loginListeners.forEach((listener) => listener(value));
}

export function loginIsRequired() {
  return loginRequired;
}

export function watchLoginRequired(listener) {
  loginListeners.add(listener);
  return () => loginListeners.delete(listener);
}

export function userCanEdit() {
  return true;
}

export function assertCanEdit() {}

export function readStoredUser() {
  try {
    const raw = localStorage.getItem(USER_STORE);
    if (!raw) return null;
    const user = JSON.parse(raw);
    if (!user || typeof user !== "object" || !user.username) return null;
    return {
      username: String(user.username),
      fullName: String(user.fullName || user.username),
      email: String(user.email || ""),
      role: String(user.role || ""),
    };
  } catch {
    return null;
  }
}

function rememberUser(profile) {
  const user = {
    username: profile.username || "",
    fullName: profile.fullName || profile.username || "",
    email: profile.email || "",
    role: profile.role || "",
  };
  if (!user.username) return null;
  try {
    localStorage.setItem(USER_STORE, JSON.stringify(user));
  } catch {
    // The header can still show the profile for this visit.
  }
  userListeners.forEach((listener) => listener(user));
  setLoginRequired(false);
  return user;
}

export function watchStoredUser(listener) {
  userListeners.add(listener);
  return () => userListeners.delete(listener);
}

export async function signOutOfLrs() {
  session = null;
  sessionExpires = 0;
  try {
    localStorage.removeItem(USER_STORE);
  } catch {
    // Storage can be blocked; the in-memory session is already cleared.
  }
  userListeners.forEach((listener) => listener(null));
  try {
    const [IdentityManager] = await loadModules([
      "esri/identity/IdentityManager",
    ]);
    IdentityManager.destroyCredentials();
  } catch {
    // ArcGIS may not be loaded yet. The stored profile is already gone.
  }
  setLoginRequired(true);
}

export function loadModules(names) {
  return new Promise((resolve, reject) => {
    const run = () => window.require(names, (...mods) => resolve(mods), reject);
    if (window.require) run();
    else {
      const script = document.createElement("script");
      script.src = "https://js.arcgis.com/4.29/";
      script.onload = run;
      script.onerror = () => reject(new Error("ArcGIS API failed to load"));
      document.head.appendChild(script);
    }
  });
}

const REMOTE = "https://gh.space.gov.rw";

function devUrl(url) {
  if (typeof url !== "string" || window.location.host === "gh.space.gov.rw")
    return url;
  let next = url.startsWith(REMOTE)
    ? `${window.location.origin}${url.slice(REMOTE.length)}`
    : url;
  const httpsLocal = `https://${window.location.host}`;
  if (window.location.protocol === "http:" && next.startsWith(httpsLocal)) {
    next = `${window.location.origin}${next.slice(httpsLocal.length)}`;
  }
  return next;
}

function installDevProxyRewrite() {
  if (window.__lrsFetchPatched || window.location.host === "gh.space.gov.rw")
    return;
  window.__lrsFetchPatched = true;
  const nativeFetch = window.fetch.bind(window);
  window.fetch = (input, init) => {
    if (typeof input === "string") return nativeFetch(devUrl(input), init);
    if (input instanceof Request) {
      const url = devUrl(input.url);
      if (url !== input.url) return nativeFetch(new Request(url, input), init);
    }
    return nativeFetch(input, init);
  };
  const open = XMLHttpRequest.prototype.open;
  XMLHttpRequest.prototype.open = function (method, url, ...rest) {
    return open.call(
      this,
      method,
      typeof url === "string" ? devUrl(url) : url,
      ...rest,
    );
  };
}

installDevProxyRewrite();

let sessionExpires = 0;

async function fetchGisToken() {
  const response = await authFetch("/api/v1/gis/token");
  if (!response.ok) {
    throw new Error(
      response.status === 401
        ? "Sign in to load the map."
        : "The map service is not signed in.",
    );
  }
  return response.json();
}

/** Get the map token from the API (which signs in to the portal) and register it with ArcGIS. */
export function signInToLrs() {
  if (session && Date.now() < sessionExpires - 5 * 60 * 1000) return session;
  session = (async () => {
    const data = await fetchGisToken();
    sessionExpires = Number(data.expires) || Date.now() + 30 * 60 * 1000;
    try {
      const [IdentityManager] = await loadModules(["esri/identity/IdentityManager"]);
      [data.server, `${REMOTE}/server`, data.portal].filter(Boolean).forEach((server) => {
        IdentityManager.registerToken({
          server,
          token: data.token,
          expires: sessionExpires,
          ssl: true,
        });
      });
    } catch {
      // REST calls below still send the token directly.
    }
    return { token: data.token, user: "", profile: null };
  })().catch((error) => {
    session = null;
    sessionExpires = 0;
    throw error;
  });
  return session;
}

/** Stop the ArcGIS API from opening its portal sign-in dialog. */
export function refusePortalDialog() {
  return loadModules(["esri/identity/IdentityManager"])
    .then(([IdentityManager]) => {
      if (IdentityManager.__lrsPortalBlocked) return;
      IdentityManager.__lrsPortalBlocked = true;
      const closeDialog = (event) => {
        try {
          event?.dialog?.destroy?.();
          event?.dialog?.close?.();
        } catch {
          // The dialog is already gone.
        }
      };
      IdentityManager.on("dialog-create", closeDialog);
    })
    .catch(() => {});
}

refusePortalDialog();

/** Authenticated ArcGIS REST call — token goes in the POST body, never the URL. */
async function portalPost(url, params = {}, options = {}) {
  const { token } = await signInToLrs();
  const body = new URLSearchParams({ f: "json", token, ...params });
  const response = await fetch(devUrl(url), {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body,
    ...options,
  });
  return response;
}

async function getJson(url) {
  const response = await portalPost(url);
  const data = await response.json();
  if (data.error)
    throw new Error(
      data.error.message || "The LRS service refused the request",
    );
  return data;
}

function pickField(fields, candidates, fallback = null) {
  const usable = fields.filter(
    (field) => !/globalid|objectid/i.test(field.name),
  );
  const names = usable.map((field) => field.name);
  const lower = names.map((name) => name.toLowerCase());
  for (const candidate of candidates) {
    const index = lower.indexOf(candidate);
    if (index >= 0) return names[index];
  }
  return fallback ? names.find((name) => fallback.test(name)) || null : null;
}

function usableLabel(value) {
  if (value === null || value === undefined) return "";
  const text = String(value).trim();
  return text && !GUID.test(text) ? text : "";
}

function carriagewayType(attributes) {
  const keys = Object.keys(attributes || {});
  const key = [
    "lane_type",
    "lanetype",
    "cway",
    "cwaytype",
    "carriageway_type",
    "carriagewaytype",
  ]
    .map((wanted) => keys.find((name) => name.toLowerCase() === wanted))
    .find(Boolean);
  const text = key ? usableLabel(attributes[key]) : "";
  if (!text) return "";
  const widthKey = keys.find((name) => /^width(_m|m)?$/i.test(name));
  const widthRaw = widthKey != null ? attributes[widthKey] : null;
  const width =
    widthRaw != null && String(widthRaw).trim() !== ""
      ? Number(String(widthRaw).match(/-?\d+(?:\.\d+)?/)?.[0])
      : NaN;
  const widthNote = Number.isFinite(width) ? ` (${width} m)` : "";
  const compact = text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
  if (/four|4\s*lane/.test(compact))
    return `Four Lane divided carriageway${widthNote}`;
  if (/two|2\s*lane/.test(compact)) return `Two lane${widthNote}`;
  if (/intermediate/.test(compact)) return `Intermediate Lane${widthNote}`;
  return `${text}${widthNote}`;
}

function maxSpeedValue(attributes) {
  const keys = Object.keys(attributes || {});
  const key =
    keys.find((name) => name.toLowerCase() === "maxspeed") ||
    keys.find((name) => /max.?speed/i.test(name));
  if (
    !key ||
    attributes[key] === null ||
    attributes[key] === undefined ||
    String(attributes[key]).trim() === ""
  )
    return 0;
  const match = String(attributes[key]).match(/-?\d+(?:\.\d+)?/);
  const value = match ? Number(match[0]) : NaN;
  return Number.isFinite(value) ? value : 0;
}

function titleOf(attributes, routeField, fallbackTitle = "Event") {
  const keys = Object.keys(attributes);
  for (const field of LABEL_FIELDS) {
    const key = keys.find((name) => name.toLowerCase() === field);
    const text = key ? usableLabel(attributes[key]) : "";
    if (text) return text;
  }
  const fallback = keys.find(
    (name) =>
      name !== routeField &&
      !SKIP_LABEL.test(name) &&
      typeof attributes[name] === "string" &&
      usableLabel(attributes[name]),
  );
  return fallback ? usableLabel(attributes[fallback]) : fallbackTitle;
}

const ROAD_ID = LRS_LAYER_DEFS.find((def) => def.route)?.id;
const MAX_PARALLEL = 3;
const CACHE_DB = "rwanda-lrs-cache";
const CACHE_STORE = "layers";

let active = 0;
const waiting = [];
async function limited(task, priority = 0) {
  if (active >= MAX_PARALLEL) {
    await new Promise((resolve) => {
      const at = waiting.findIndex((item) => item.priority < priority);
      waiting.splice(at < 0 ? waiting.length : at, 0, { resolve, priority });
    });
  }
  active += 1;
  try {
    return await task();
  } finally {
    active -= 1;
    waiting.shift()?.resolve();
  }
}

function openCache() {
  return new Promise((resolve, reject) => {
    if (!window.indexedDB) {
      reject(new Error("IndexedDB unavailable"));
      return;
    }
    const request = indexedDB.open(CACHE_DB, 1);
    request.onupgradeneeded = () =>
      request.result.createObjectStore(CACHE_STORE);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

/** Drops the local layer cache so the next load reads everything from the server. */
export async function clearLayerCache() {
  try {
    const db = await openCache();
    db.transaction(CACHE_STORE, "readwrite").objectStore(CACHE_STORE).clear();
  } catch {
    /* nothing cached */
  }
}

const failedLayers = new Set();

/** Titles of layers that could not be downloaded this session. */
export function failedLayerTitles() {
  return [...failedLayers];
}
function layerOf(def) {
  if (!layerPromises.has(def.id)) {
    layerPromises.set(
      def.id,
      fetchLayerOnce(def)
      .catch((error) => {
        console.error(def.title, error);
        failedLayers.add(def.title);
          return {
            id: def.id,
            name: def.title,
            features: [],
            fields: [],
            oidField: "OBJECTID",
            geometryType: def.kind === "point" ? "point" : "polyline",
            routeField: null,
            fromField: null,
            toField: null,
            def,
          };
      })
      .then((layer) => {
        publishLayer(layer);
        return layer;
        }),
    );
  }
  return layerPromises.get(def.id);
}

const metaCache = new Map();

function layerMeta(layerId, service = LRS) {
  const key = `${service}/${layerId}`;
  if (!metaCache.has(key)) metaCache.set(key, getJson(`${service}/${layerId}`));
  return metaCache.get(key);
}

function namedField(fields, candidates, fallback) {
  return pickField(fields, candidates, fallback);
}

function whereEquals(field, value, type) {
  const text = String(value ?? "")
    .trim()
    .replace(/'/g, "''");
  if (
    /Integer|Double|Single|Small|OID/i.test(type || "") &&
    /^-?\d+(\.\d+)?$/.test(text)
  )
    return `${field} = ${text}`;
  return `${field} = '${text}'`;
}

async function queryFeatures(layerId, params, attempts = 4, service = LRS) {
  let lastError;
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    try {
      const data = await limited(
        async () => {
          const response = await portalPost(
            `${service}/${layerId}/query`,
            params,
          );
        if (!response.ok) throw new Error(`Query failed ${response.status}`);
        return response.json();
        },
        layerId === ROAD_ID ? 1 : 0,
      );
      if (data.error) throw new Error(data.error.message || "Query failed");
      return {
        features: data.features || [],
        exceeded: Boolean(data.exceededTransferLimit),
      };
    } catch (error) {
      lastError = error;
      if (attempt < attempts - 1)
        console.warn(
          `[LRS] Layer ${layerId} request failed (${error.message}); retrying…`,
        );
      await new Promise((resolve) => setTimeout(resolve, 600 * 2 ** attempt));
    }
  }
  throw lastError;
}

async function queryPages(layerId, params, pageCap = 8, service = LRS) {
  const features = [];
  const size = Number(params.resultRecordCount || 500);
  let offset = 0;
  for (let page = 0; page < pageCap; page += 1) {
    const batch = await queryFeatures(
      layerId,
      {
        ...params,
        resultOffset: String(offset),
        resultRecordCount: String(size),
      },
      4,
      service,
    );
    features.push(...batch.features);
    if (!batch.exceeded || !batch.features.length) break;
    offset += batch.features.length;
  }
  return features;
}

async function queryRaw(layerId, params, service = LRS, timeoutMs = 20000) {
  const response = await portalPost(`${service}/${layerId}/query`, params, {
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!response.ok) throw new Error(`Query failed ${response.status}`);
  const data = await response.json();
  if (data.error) throw new Error(data.error.message || "Query failed");
  return data;
}

function fieldNamed(meta, pattern) {
  return (
    (meta.fields || []).find((field) => pattern.test(field.name))?.name || ""
  );
}

async function countLayer(def) {
  const data = await queryRaw(
    def.id,
    { where: "1=1", returnCountOnly: "true" },
    def.service || LRS,
  );
  return Number(data.count) || 0;
}

/** One road per route code. Several route ids that share a code count once. */
async function countDistinctCodes(def, where = "1=1") {
  const meta = await layerMeta(def.id, def.service || LRS);
  const codeField = namedField(meta.fields || [], [
    "road_code",
    "roadcode",
    "routecode",
    "route_code",
  ]);
  if (!codeField) return countLayer(def);
  const seen = new Set();
  let offset = 0;
  for (let page = 0; page < 8; page += 1) {
    const data = await queryRaw(
      def.id,
      {
        where,
        returnGeometry: "false",
        returnDistinctValues: "true",
        outFields: codeField,
        orderByFields: codeField,
        resultOffset: String(offset),
        resultRecordCount: "2000",
      },
      def.service || LRS,
    );
    const batch = data.features || [];
    batch.forEach((feature) => {
      const text = String(
        attributeOf(feature.attributes, codeField) ?? "",
      ).trim();
      if (!text || /[{}]/.test(text)) return;
      seen.add(text.toUpperCase());
    });
    if (!data.exceededTransferLimit || !batch.length) break;
    offset += batch.length;
  }
  return seen.size;
}

const VALUE_FIELD_ALIASES = {
  3: [
    "lane_type",
    "lanetype",
    "cway",
    "cwaytype",
    "carriageway_type",
    "carriagewaytype",
  ],
  6: [
    "drainage_type_lhs",
    "drainage_type_rhs",
    "drainage_type",
    "draintype",
    "drain_type",
  ],
  10: ["pavement_category", "pavement_type", "pavementcategory"],
  14: ["maxspeed", "speed_limit", "speedlimit", "speed"],
  19: ["severity"],
};

function valueFieldOf(meta, def) {
  const aliases =
    VALUE_FIELD_ALIASES[def.id] ||
    [VALUE_COLORS[def.id]?.field].filter(Boolean);
  const fields = meta.fields || [];
  for (const alias of aliases) {
    const hit = fields.find(
      (item) => item.name.toLowerCase() === alias.toLowerCase(),
    );
    if (hit) return hit;
  }
  return null;
}

function pciStatus(raw) {
  const text = String(raw ?? "").trim();
  if (!text) return "No data";
  const before = text.split("(")[0].trim();
  const compact = before
    .toLowerCase()
    .replace(/[^a-z\s]/g, " ")
    .trim();
  if (/very\s*poor/.test(compact)) return "Very Poor";
  if (/\bpoor\b/.test(compact)) return "Poor";
  if (/\bfair\b/.test(compact)) return "Fair";
  if (/\bgood\b/.test(compact)) return "Good";
  if (/\bexcellent\b/.test(compact)) return "Excellent";
  return before || text;
}

function typeName(layerId, raw, fieldName = "") {
  const text = String(raw ?? "").trim();
  if (!text) return "No data";
  if (/pci_range|pci_status|pci$|condition/i.test(fieldName)) {
    return pciStatus(text);
  }
  if (layerId === 3) {
    const compact = text
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, " ")
      .trim();
    if (/four|4\s*lane/.test(compact)) return "Four Lane divided";
    if (/two|2\s*lane/.test(compact)) return "Two lane";
    if (/intermediate/.test(compact)) return "Intermediate Lane";
    if (compact.includes("undivided")) return "Undivided";
    if (compact.includes("divided") || compact === "dual") return "Divided";
  }
  return text;
}

function typeClause(field, key) {
  const column = `UPPER(${field.name})`;
  if (
    /integer|double|single/i.test(field.type || "") &&
    /^-?\d+(\.\d+)?$/.test(key)
  )
    return `${field.name} = ${key}`;
  if (key === "divided")
    return `${column} LIKE '%DIVIDED%' AND ${column} NOT LIKE '%UNDIVIDED%'`;
  if (key === "undivided") return `${column} LIKE '%UNDIVIDED%'`;
  const safe = key.toUpperCase().replace(/'/g, "''");
  return `${column} = '${safe}'`;
}

const GEOGRAPHIC_WKIDS = new Set([4326, 4269, 4283, 4258]);

function attributeOf(attributes, name) {
  if (!attributes || !name) return undefined;
  if (name in attributes) return attributes[name];
  const key = Object.keys(attributes).find(
    (item) => item.toLowerCase() === name.toLowerCase(),
  );
  return key ? attributes[key] : undefined;
}

/**
 * Length comes from the route measures, which this app already treats as kilometres.
 * Geometry length is only a fallback: it is degrees on these layers, so dividing it by
 * 1,000 turned 5,400 km into 0.05 and the chart rounded that to 0.
 */
function lengthPlan(meta) {
  const fields = meta.fields || [];
  const from = namedField(fields, FROM_FIELDS);
  const to = namedField(fields, TO_FIELDS);
  if (from && to && from !== to) {
    return {
      kind: "measure",
      from,
      to,
      stats: [
        {
          statisticType: "sum",
          onStatisticField: from,
          outStatisticFieldName: "m_from",
        },
        {
          statisticType: "sum",
          onStatisticField: to,
          outStatisticFieldName: "m_to",
        },
      ],
      km: (attributes, perUnit) =>
        Math.max(
          0,
          ((Number(attributeOf(attributes, "m_to")) || 0) -
            (Number(attributeOf(attributes, "m_from")) || 0)) /
            perUnit,
        ),
    };
  }
  const shapeLength =
    meta.geometryProperties?.shapeLengthFieldName ||
    fields.find((item) =>
      /^(shape__length|shape_length|st_length\(shape\)|shape\.stlength\(\))$/i.test(
        item.name,
      ),
    )?.name;
  if (!shapeLength) return { kind: "none", stats: [], km: () => null };
  const sr = meta.extent?.spatialReference || meta.sourceSpatialReference || {};
  const geographic =
    GEOGRAPHIC_WKIDS.has(sr.latestWkid || sr.wkid) ||
    GEOGRAPHIC_WKIDS.has(sr.wkid);
  return {
    kind: "shape",
    stats: [
      {
        statisticType: "sum",
        onStatisticField: shapeLength,
        outStatisticFieldName: "len_raw",
      },
    ],
    km: (attributes) => {
      const raw = Number(attributeOf(attributes, "len_raw")) || 0;
      return geographic ? raw * 111.32 : raw / 1000;
    },
  };
}

/** Measures longer than any road in Rwanda are stored in metres. */
async function measureDivisor(def, plan) {
  if (plan.kind !== "measure") return 1;
  try {
    const data = await queryRaw(
      def.id,
      {
        where: `${plan.to} > 0`,
        outFields: plan.to,
        returnGeometry: "false",
        orderByFields: `${plan.to} DESC`,
        resultRecordCount: "1",
      },
      def.service || LRS,
    );
    const maxTo =
      Number(attributeOf(data.features?.[0]?.attributes, plan.to)) || 0;
    return maxTo > 400 ? 1000 : 1;
  } catch {
    return 1;
  }
}

async function groupLayer(
  def,
  field,
  where = "1=1",
  length = { stats: [], km: () => null },
) {
  const service = def.service || LRS;
  const oid = field.oid || "objectid";
  const count = {
    statisticType: "count",
    onStatisticField: oid,
    outStatisticFieldName: "count",
  };
  const run = (stats) =>
    queryRaw(
      def.id,
      {
        where,
        returnGeometry: "false",
        groupByFieldsForStatistics: field.name,
        outStatistics: JSON.stringify([count, ...stats]),
        resultRecordCount: "15",
      },
      service,
    );
  let data;
  let measured = length.stats.length > 0;
  try {
    data = await run(length.stats);
  } catch (error) {
    if (!measured) throw error;
    measured = false;
    data = await run([]);
  }
  return (data.features || []).map((feature) => ({
    name:
      String(attributeOf(feature.attributes, field.name) ?? "").trim() ||
      "No data",
    count: Number(attributeOf(feature.attributes, "count")) || 0,
    km: measured ? length.km(feature.attributes) : null,
  }));
}

async function typeGroups(def, where = "1=1") {
  const meta = await layerMeta(def.id, def.service || LRS);
  const field = valueFieldOf(meta, def);
  if (!field) return [];
  const oid =
    (meta.fields || []).find((item) => item.type === "esriFieldTypeOID")
      ?.name || "objectid";
  const plan =
    def.kind === "line" ? lengthPlan(meta) : { stats: [], km: () => null };
  const perUnit = await measureDivisor(def, plan);
  const length = {
    stats: plan.stats,
    km: (attributes) => plan.km(attributes, perUnit),
  };
  const merge = (rows) => {
    const merged = new Map();
    rows.forEach((row) => {
      const name = typeName(def.id, row.name);
      const entry = merged.get(name) || { name, count: 0, km: null };
      entry.count += row.count;
      if (Number.isFinite(row.km)) entry.km = (entry.km || 0) + row.km;
      merged.set(name, entry);
    });
    return [...merged.values()]
      .filter((row) => row.count > 0)
      .sort((a, b) => b.count - a.count);
  };
  try {
    const rows = await groupLayer(def, { ...field, oid }, where, length);
    if (rows.length) return merge(rows);
  } catch {
    /* Count each known type on its own when the service rejects a grouped query. */
  }
  const keys = Object.keys(VALUE_COLORS[def.id]?.colors || {});
  const rows = await Promise.all(
    keys.map(async (key) => {
      const clause = typeClause(field, key);
      const scoped = where === "1=1" ? clause : `(${where}) AND (${clause})`;
      const data = await queryRaw(
        def.id,
        { where: scoped, returnCountOnly: "true" },
        def.service || LRS,
      );
      let km = null;
      if (length.stats.length && Number(data.count) > 0) {
        try {
          const sums = await queryRaw(
            def.id,
            {
              where: scoped,
              returnGeometry: "false",
              outStatistics: JSON.stringify(length.stats),
            },
            def.service || LRS,
          );
          km = length.km(sums.features?.[0]?.attributes);
        } catch {
          km = null;
        }
      }
      return {
        name: typeName(def.id, key),
        count: Number(data.count) || 0,
        km,
      };
    }),
  );
  return merge(rows);
}

const BOUNDARY_LEVELS = [
  { id: "province", label: "Province", pattern: /^province(_name)?$/i },
  { id: "district", label: "District", pattern: /^district(_name)?$/i },
  { id: "sector", label: "Sector", pattern: /^sector(_name)?$/i },
  { id: "cell", label: "Cell", pattern: /^cell(_name)?$/i },
  { id: "village", label: "Village", pattern: /^village(_name)?$/i },
];

async function queryBoundary(params) {
  const response = await portalPost(`${VILLAGE_BOUNDARY}/query`, params, {
    signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) throw new Error(`Query failed ${response.status}`);
  const data = await response.json();
  if (data.error) throw new Error(data.error.message || "Query failed");
  return data;
}

function namesFrom(data, field) {
  return [
    ...new Set(
      (data.features || [])
        .map((feature) => String(feature.attributes?.[field] ?? "").trim())
        .filter(Boolean),
    ),
  ].sort((a, b) => a.localeCompare(b));
}

/** Admin levels that actually exist on the village boundary layer, in cascade order. */
export async function loadBoundaryLevels() {
  const meta = await getJson(VILLAGE_BOUNDARY);
  const fields = meta.fields || [];
  return BOUNDARY_LEVELS.map((level) => {
    const field = fields.find((item) => level.pattern.test(item.name));
    return field
      ? {
          id: level.id,
          label: level.label,
          field: field.name,
          type: field.type || "",
        }
      : null;
  }).filter(Boolean);
}

/** Distinct names for one boundary level, limited by the parents already chosen. */
export async function loadBoundaryChoices(level, parents) {
  const where = parents.length
    ? parents
        .map((parent) => whereEquals(parent.field, parent.value, parent.type))
        .join(" AND ")
    : "1=1";
  const data = await queryBoundary({
    where,
    returnGeometry: "false",
    returnDistinctValues: "true",
    outFields: level.field,
    orderByFields: level.field,
    resultRecordCount: "2000",
  });
  return namesFrom(data, level.field);
}

async function assetField(def, levelId) {
  const level = BOUNDARY_LEVELS.find((item) => item.id === levelId);
  if (!level) return null;
  const meta = await layerMeta(def.id, def.service || LRS);
  const name = fieldNamed(meta, level.pattern);
  if (!name) return null;
  const type =
    (meta.fields || []).find((field) => field.name === name)?.type || "";
  return { name, type };
}

/** Count each layer inside one named boundary, using that layer's matching field. */
export async function countOverviewArea(levelId, areaName) {
  const layers = LRS_LAYER_DEFS.filter(
    (def) => def.kind === "point" || def.kind === "line",
  );
  return Promise.all(
    layers.map(async (def) => {
      try {
        const field = await assetField(def, levelId);
        if (!field) return { id: def.id, count: null };
        const where = whereEquals(field.name, areaName, field.type);
        if (def.route)
          return { id: def.id, count: await countDistinctCodes(def, where) };
        const data = await queryRaw(
          def.id,
          {
            where,
            returnCountOnly: "true",
          },
          def.service || LRS,
        );
        return { id: def.id, count: Number(data.count) || 0 };
      } catch {
        return { id: def.id, count: null };
      }
    }),
  );
}

/** Type counts for line events, limited to one boundary when a filter is set. */
export async function groupOverviewTypes(levelId, areaName) {
  const lines = LRS_LAYER_DEFS.filter(
    (def) => def.kind === "line" && !def.route && VALUE_COLORS[def.id],
  );
  return Promise.all(
    lines.map(async (def) => {
      try {
        const field = levelId ? await assetField(def, levelId) : null;
        if (levelId && !field) return { id: def.id, groups: null };
        const where = field
          ? whereEquals(field.name, areaName, field.type)
          : "1=1";
        return { id: def.id, groups: await typeGroups(def, where) };
      } catch {
        return { id: def.id, groups: [] };
      }
    }),
  );
}

const ROAD_FIELD_CANDIDATES = [
  "road_code",
  "roadcode",
  "route_code",
  "routecode",
  "routeid",
  "route_id",
  "routename",
  "route_name",
  "link_name",
  "road_name",
];

/** Field map for overview FeatureLayers: boundary fields + optional type field. */
export async function loadOverviewFields() {
  const layers = LRS_LAYER_DEFS.filter(
    (def) => def.kind === "point" || def.kind === "line",
  );
  const entries = await Promise.all(
    layers.map(async (def) => {
      try {
        const meta = await layerMeta(def.id, def.service || LRS);
        const boundary = {};
        for (const level of BOUNDARY_LEVELS) {
          const name = fieldNamed(meta, level.pattern);
          if (!name) continue;
          const type =
            (meta.fields || []).find((field) => field.name === name)?.type ||
            "";
          boundary[level.id] = { name, type };
        }
        const value = valueFieldOf(meta, def);
        const fieldNames = (meta.fields || []).map((field) => field.name);
        const roadFields = ROAD_FIELD_CANDIDATES.filter((name) =>
          fieldNames.some((item) => item.toLowerCase() === name.toLowerCase()),
        ).map(
          (name) =>
            fieldNames.find(
              (item) => item.toLowerCase() === name.toLowerCase(),
            ) || name,
        );
        return [
          def.id,
          {
            boundary,
            value: value ? { name: value.name, type: value.type || "" } : null,
            roadFields,
            route: Boolean(def.route),
          },
        ];
      } catch {
        return [
          def.id,
          {
            boundary: {},
            value: null,
            roadFields: [],
            route: Boolean(def.route),
          },
        ];
      }
    }),
  );
  return Object.fromEntries(entries);
}

function typeEqualsClause(fieldName, fieldType, rawValue) {
  const safe = String(fieldName || "").replace(/[^A-Za-z0-9_]/g, "");
  if (!safe) return "";
  const value = String(rawValue ?? "").trim();
  if (!value) return "";
  if (/^no\s*data$/i.test(value)) {
    return `(${safe} IS NULL OR ${safe} = '' OR UPPER(${safe}) = 'NO DATA')`;
  }
  const numeric =
    /Integer|SmallInteger|Double|Single|OID|Long/i.test(
      String(fieldType || ""),
    ) || /^-?\d+(\.\d+)?$/.test(value);
  if (numeric && Number.isFinite(Number(value))) {
    return `${safe} = ${Number(value)}`;
  }
  const text = value.replace(/'/g, "''").toUpperCase();
  // PCI labels are often "Fair(25-50)" — match the status prefix.
  if (/pci_range|pci_status|pci$|condition/i.test(safe)) {
    if (/^VERY\s*POOR$/i.test(value)) {
      return `UPPER(${safe}) LIKE 'VERY%POOR%'`;
    }
    if (/^POOR$/i.test(value)) {
      return `(UPPER(${safe}) LIKE 'POOR%' AND UPPER(${safe}) NOT LIKE 'VERY%')`;
    }
    return `UPPER(${safe}) LIKE '${text}%'`;
  }
  // Surface / type: keep exact match, also allow the value as a whole-word prefix.
  if (/surface|pavement_type|pavement_category/i.test(safe)) {
    return `(UPPER(${safe}) = '${text}' OR UPPER(${safe}) LIKE '${text} %' OR UPPER(${safe}) LIKE '% ${text}' OR UPPER(${safe}) LIKE '% ${text} %')`;
  }
  return `UPPER(${safe}) = '${text}'`;
}

/** Build a definitionExpression for overview map filters. */
export function overviewWhere(spec, boundary, typeNeedle = "", extras = {}) {
  const parts = [];
  const levelId = boundary?.id || "";
  const areaName = boundary?.name || "";
  if (levelId && areaName) {
    const field = spec?.boundary?.[levelId];
    // Layers without a matching admin field still stay visible; the map
    // applies a spatial filter against the selected boundary polygon.
    if (field?.name) parts.push(whereEquals(field.name, areaName, field.type));
  }
  const needle = String(typeNeedle || "")
    .trim()
    .toLowerCase();
  if (needle && spec?.value?.name) {
    const safe = String(spec.value.name).replace(/[^A-Za-z0-9_]/g, "");
    if (safe) {
      // Exact paved/unpaved (avoid LIKE matching "unpaved" when searching "paved").
      if (needle === "paved" || needle === "unpaved") {
        parts.push(`UPPER(${safe}) = '${needle.toUpperCase()}'`);
      } else {
        const text = needle.replace(/'/g, "''");
        parts.push(`LOWER(${safe}) LIKE '%${text}%'`);
      }
    }
  }
  const typeValue = String(extras.typeValue || extras.surface || "")
    .trim()
    .toLowerCase();
  if (typeValue) {
    const fieldName =
      spec?.value?.name ||
      (extras.layerId != null
        ? VALUE_FIELD_ALIASES[extras.layerId]?.[0]
        : null) ||
      (typeValue === "paved" || typeValue === "unpaved"
        ? VALUE_FIELD_ALIASES[PAVEMENT_LAYER_ID]?.[0]
        : null);
    const clause = typeEqualsClause(fieldName, spec?.value?.type, typeValue);
    // Drainage: a segment matches when either side (LHS or RHS) has the value.
    const alt = extras.typeAltField
      ? typeEqualsClause(extras.typeAltField, spec?.value?.type, typeValue)
      : "";
    if (clause) parts.push(alt ? `(${clause} OR ${alt})` : clause);
  }
  const roadFields = (spec?.roadFields || []).length
    ? spec.roadFields
    : ROAD_FIELD_CANDIDATES;
  const safeRoadFields = roadFields
    .map((name) => String(name || "").replace(/[^A-Za-z0-9_]/g, ""))
    .filter(Boolean);
  const roadKey = String(extras.roadKey || "")
    .trim()
    .replace(/'/g, "''");
  if (roadKey && safeRoadFields.length) {
    // Route-id columns also match the road's route ids (code → ids from the network).
    const ids = (extras.roadIds || [])
      .map((item) =>
        String(item || "")
          .trim()
          .replace(/'/g, "''"),
      )
      .filter(Boolean)
      .slice(0, 200);
    const clauses = safeRoadFields.map((name) =>
      ids.length && /^(routeid|route_id|roadid|road_id)$/i.test(name)
        ? `${name} IN (${[roadKey, ...ids].map((item) => `'${item}'`).join(",")})`
        : `${name} = '${roadKey}'`,
    );
    parts.push(`(${clauses.join(" OR ")})`);
  } else if (
    !roadKey &&
    Array.isArray(extras.roadKeys) &&
    extras.roadKeys.length
  ) {
    const keys = [
      ...new Set(
        extras.roadKeys
          .map((item) =>
            String(item || "")
              .trim()
              .replace(/'/g, "''"),
          )
          .filter(Boolean),
      ),
    ].slice(0, 200);
    if (keys.length && safeRoadFields.length) {
      const list = keys.map((item) => `'${item}'`).join(",");
      // Match road_code / routeid / name — codes and ids both appear in analysis lists.
      parts.push(
        `(${safeRoadFields
          .map((name) =>
            keys.length === 1
              ? `${name} = '${keys[0]}'`
              : `${name} IN (${list})`,
          )
          .join(" OR ")})`,
      );
    }
  }
  return { hide: false, where: parts.length ? parts.join(" AND ") : null };
}

/** Admin FeatureServer layer ids for drawing and spatial filters. */
export const ADMIN_BOUNDARY_LAYERS = {
  province: 2,
  district: 1,
  sector: 3,
  cell: 0,
  village: 4,
};

const ADMIN_NAME_FIELDS = {
  province: ["province", "province_name", "province_en"],
  district: ["district", "district_name"],
  sector: ["sector", "sector_name"],
  cell: ["cell", "cell_name"],
  village: ["village", "village_name"],
};

async function adminNameField(levelId, layerId) {
  const meta = await getJson(`${ADMIN}/${layerId}`);
  const wanted = ADMIN_NAME_FIELDS[levelId] || [];
  for (const name of wanted) {
    const hit = (meta.fields || []).find(
      (field) => field.name.toLowerCase() === name.toLowerCase(),
    );
    if (hit) return { name: hit.name, type: hit.type || "" };
  }
  const fallback = (meta.fields || []).find((field) =>
    new RegExp(`^${levelId}(_name)?$`, "i").test(field.name),
  );
  return fallback ? { name: fallback.name, type: fallback.type || "" } : null;
}

/** Geographic extent for the selected admin boundary (WGS84). */
export async function loadBoundaryExtent(level, areaName) {
  if (!level?.field || !areaName) return null;
  const data = await queryBoundary({
    where: whereEquals(level.field, areaName, level.type),
    returnExtentOnly: "true",
    returnGeometry: "false",
    outSR: "4326",
  });
  const extent = data.extent;
  if (
    !extent ||
    ![extent.xmin, extent.ymin, extent.xmax, extent.ymax].every(Number.isFinite)
  ) {
    return null;
  }
  return {
    xmin: extent.xmin,
    ymin: extent.ymin,
    xmax: extent.xmax,
    ymax: extent.ymax,
    spatialReference: extent.spatialReference || { wkid: 4326 },
  };
}

/** Polygon geometry for the selected admin boundary (WGS84 rings). */
export async function loadBoundaryGeometry(level, areaName) {
  if (!level?.id || !areaName) return null;
  const layerId = ADMIN_BOUNDARY_LAYERS[level.id];
  if (layerId == null) {
    const data = await queryBoundary({
      where: whereEquals(level.field, areaName, level.type),
      returnGeometry: "true",
      outFields: level.field,
      outSR: "4326",
      resultRecordCount: "2000",
    });
    const rings = (data.features || [])
      .map((feature) => feature.geometry?.rings)
      .filter((item) => item?.length);
    if (!rings.length) return null;
    return {
      rings: rings.flat(),
      spatialReference: { wkid: 4326 },
      extent: data.features?.[0]?.geometry
        ? null
        : await loadBoundaryExtent(level, areaName),
    };
  }
  const field = await adminNameField(level.id, layerId);
  if (!field) return null;
  const response = await portalPost(
    `${ADMIN}/${layerId}/query`,
    {
      where: whereEquals(field.name, areaName, field.type),
      returnGeometry: "true",
      outFields: field.name,
      outSR: "4326",
      resultRecordCount: "50",
    },
    { signal: AbortSignal.timeout(10000) },
  );
  if (!response.ok) throw new Error(`Query failed ${response.status}`);
  const data = await response.json();
  if (data.error) throw new Error(data.error.message || "Query failed");
  const rings = (data.features || [])
    .map((feature) => feature.geometry?.rings)
    .filter((item) => item?.length);
  if (!rings.length) return null;
  return {
    rings: rings.flat(),
    spatialReference: { wkid: 4326 },
  };
}

/** Counts and grouped values for the overview page. One light query per layer. */
export async function loadOverview() {
  const layers = LRS_LAYER_DEFS.filter(
    (def) => def.kind === "point" || def.kind === "line",
  );
  return Promise.all(
    layers.map(async (def) => {
      const base = {
        id: def.id,
        title: def.title,
        kind: def.kind,
        group: def.group,
        swatch: def.swatch,
        shape: def.shape,
        route: Boolean(def.route),
      };
      try {
        const count = def.route
          ? await countDistinctCodes(def)
          : await countLayer(def);
        let groups = [];
        let splitField = "";
        if (def.kind === "line" && !def.route && VALUE_COLORS[def.id]) {
          try {
            groups = await typeGroups(def);
            splitField =
              VALUE_FIELD_ALIASES[def.id]?.[0] || VALUE_COLORS[def.id].field;
          } catch {
            groups = [];
          }
        }
        return { ...base, count, groups, splitField, error: "" };
      } catch {
        // Keep the card visible without error text; Overview shows a loader instead.
        return {
          ...base,
          count: null,
          groups: [],
          splitField: "",
          error: "",
        };
      }
    }),
  );
}

async function roadFields() {
  const meta = await layerMeta(ROAD_ID);
  const fields = meta.fields || [];
  const routeField = namedField(fields, ROUTE_FIELDS, /routeid/i);
  const routeType =
    fields.find((field) => field.name === routeField)?.type || "";
  const codeField = namedField(fields, CODE_FIELDS);
  return { fields, routeField, routeType, codeField };
}

function extentParams(extent, kind) {
  const width = Math.abs(extent.xmax - extent.xmin);
  const faithful = kind !== "point" && width < 0.05;
  const params = {
    where: "1=1",
    geometry: JSON.stringify({
      xmin: extent.xmin,
      ymin: extent.ymin,
      xmax: extent.xmax,
      ymax: extent.ymax,
      spatialReference: { wkid: 4326 },
    }),
    geometryType: "esriGeometryEnvelope",
    inSR: "4326",
    spatialRel: "esriSpatialRelIntersects",
    outFields: "*",
    returnGeometry: "true",
    outSR: "4326",
    geometryPrecision: faithful ? "6" : "5",
    resultRecordCount: kind === "point" ? "600" : "400",
  };
  if (kind === "point") return params;
  if (faithful) params.returnTrueCurves = "true";
  else
    params.maxAllowableOffset = String(
      Math.min(0.0012, Math.max(0.000025, width / 5000)),
    );
  return params;
}

/** Warm the road-layer metadata so the first geometry query does not wait on it. */
export function prepareRoads() {
  return roadFields()
    .then(() => {})
    .catch(() => {});
}

/** Roads in a longitude/latitude box. A local box returns the published curves in one request. */
export async function loadRoadsInExtent(extent) {
  const meta = await layerMeta(ROAD_ID);
  const fields = meta.fields || [];
  const routeField = namedField(fields, ROUTE_FIELDS, /routeid/i);
  const oidField =
    fields.find((field) => field.type === "esriFieldTypeOID")?.name ||
    "OBJECTID";
  const width = Math.abs(extent.xmax - extent.xmin);
  const local = width < 0.12;
  const params = {
    where: "1=1",
    geometry: JSON.stringify({
      xmin: extent.xmin,
      ymin: extent.ymin,
      xmax: extent.xmax,
      ymax: extent.ymax,
      spatialReference: { wkid: 4326 },
    }),
    geometryType: "esriGeometryEnvelope",
    inSR: "4326",
    spatialRel: "esriSpatialRelIntersects",
    outFields: routeField ? `${oidField},${routeField}` : oidField,
    returnGeometry: "true",
    returnTrueCurves: "true",
    returnZ: "false",
    returnM: "false",
    outSR: "4326",
    resultRecordCount: local ? "80" : "120",
  };
  if (!local)
    params.maxAllowableOffset = String(
      Math.min(0.0004, Math.max(0.00003, width / 8000)),
    );
  const features = await queryPages(ROAD_ID, params, local ? 2 : 1);
  return { features, routeField };
}

const PAVEMENT_FIELDS = [
  "objectid",
  "routeid",
  "routename",
  "frommeasure",
  "tomeasure",
  "road_code",
  "road_category",
  "lenght_km",
  "link_name",
  "pavement_category",
  "pavement_type",
  "surface_type",
  "roughness",
  "roughness_range",
  "cracking",
  "potholes",
  "ravelling",
  "edgebreak",
  "bleeding",
  "depression",
  "shoving",
  "shoulder",
  "rutting",
  "pci_value",
  "pci_range",
  "survey_year",
].join(",");

function pavementQuery(extra) {
  return {
    where: "1=1",
    outFields: PAVEMENT_FIELDS,
    returnGeometry: "true",
    returnZ: "false",
    returnM: "false",
    outSR: "4326",
    geometryPrecision: "5",
    ...extra,
  };
}

/** Pavement segments that cross a longitude/latitude box. */
export async function loadPavementInExtent(extent) {
  const width = Math.abs(extent.xmax - extent.xmin);
  const pageSize = 400;
  const pages = width < 0.15 ? 4 : 2;
  const params = pavementQuery({
    geometry: JSON.stringify({
      xmin: extent.xmin,
      ymin: extent.ymin,
      xmax: extent.xmax,
      ymax: extent.ymax,
      spatialReference: { wkid: 4326 },
    }),
    geometryType: "esriGeometryEnvelope",
    inSR: "4326",
    spatialRel: "esriSpatialRelIntersects",
    resultRecordCount: String(pageSize),
  });
  if (width >= 0.08)
    params.maxAllowableOffset = String(
      Math.min(0.001, Math.max(0.00004, width / 6000)),
    );
  const features = await queryPages(PAVEMENT_LAYER_ID, params, pages, LRS);
  return { features, truncated: features.length >= pageSize * pages };
}

/** Route name and code for every pavement road, without geometry. */
export async function loadPavementIndex() {
  return queryPages(
    PAVEMENT_LAYER_ID,
    pavementQuery({
      returnGeometry: "false",
      outFields: "routeid,routename,road_code,link_name,road_category",
      resultRecordCount: "500",
    }),
    4,
    LRS,
  );
}

/** Every pavement segment for one road code, route id, or route name. */
export async function loadPavementRoad(key) {
  const value = String(key ?? "")
    .trim()
    .replace(/'/g, "''");
  if (!value) return [];
  const where = `road_code = '${value}' OR routeid = '${value}' OR routename = '${value}'`;
  return queryPages(
    PAVEMENT_LAYER_ID,
    pavementQuery({ where, resultRecordCount: "500" }),
    8,
    LRS,
  );
}

let routeCodesPromise = null;
/** Route id → road code (NR1, …) from the road network, loaded once. */
function routeCodeMap() {
  routeCodesPromise ||= loadRouteCatalog()
    .then((routes) => {
      const map = new Map();
      routes.forEach((route) => {
        if (route.code) map.set(routeKey(route.id), route.code);
      });
      return map;
    })
    .catch(() => {
      routeCodesPromise = null;
      return new Map();
    });
  return routeCodesPromise;
}

const ROAD_NAME_FIELDS = [
  "routename",
  "route_name",
  "link_name",
  "road_name",
  "roadname",
];
const ROAD_CODE_FIELDS = ["road_code", "roadcode", "routecode", "route_code"];
const ROUTE_ID_FIELDS = ROUTE_FIELDS.filter((name) => !/name/.test(name));

function findNamedField(fields, aliases = []) {
  for (const alias of aliases) {
    const hit = (fields || []).find(
      (field) => field.name.toLowerCase() === String(alias).toLowerCase(),
    );
    if (hit) return hit;
  }
  return null;
}

function drainagePair(fields, mode = "type") {
  const spec = DRAINAGE_FIELDS[mode] || DRAINAGE_FIELDS.type;
  const lhs = findNamedField(fields, spec.lhs);
  const rhs = findNamedField(fields, spec.rhs);
  if (lhs && rhs) return { lhs, rhs, mode: mode || "type" };
  // Fall back to type columns when condition fields are missing.
  if (mode !== "type") {
    const typeSpec = DRAINAGE_FIELDS.type;
    const typeLhs = findNamedField(fields, typeSpec.lhs);
    const typeRhs = findNamedField(fields, typeSpec.rhs);
    if (typeLhs && typeRhs) return { lhs: typeLhs, rhs: typeRhs, mode: "type" };
  }
  return null;
}

/** A segment's score: the numeric column, else the midpoint of a range label like "Fair(25-50)". */
function segmentScore(raw, rangeText) {
  const direct =
    raw === null || raw === undefined || String(raw).trim() === ""
      ? NaN
      : Number(raw);
  if (Number.isFinite(direct)) return direct;
  const text = String(rangeText ?? "");
  const numbers = (text.match(/\d+(?:\.\d+)?/g) || []).map(Number);
  if (!numbers.length) return NaN;
  if (numbers.length >= 2) return (numbers[0] + numbers[1]) / 2;
  return numbers[0];
}

export async function loadLineEventRoadStats(
  layerId,
  levelId = "",
  areaName = "",
  options = {},
) {
  const def = LRS_LAYER_DEFS.find((item) => item.id === Number(layerId));
  if (!def || def.kind !== "line") return [];
  const area = levelId && areaName ? await assetField(def, levelId) : null;
  const where = area ? whereEquals(area.name, areaName, area.type) : "1=1";
  const meta = await layerMeta(def.id, def.service || LRS);
  const fields = meta.fields || [];
  const override = String(options.valueField || "").trim();
  const value = override
    ? fields.find(
        (field) => field.name.toLowerCase() === override.toLowerCase(),
      ) || { name: override, type: "" }
    : valueFieldOf(meta, def);
  const drain =
    def.id === 6 ? drainagePair(fields, options.drainageMode || "type") : null;
  const dualDrain = Boolean(drain?.lhs && drain?.rhs);
  const widthField = fields.find((field) => /^width(_m|m)?$/i.test(field.name));
  const speedField =
    def.id === 14
      ? value ||
        fields.find((field) =>
          /maxspeed|speed_limit|speedlimit/i.test(field.name),
        )
      : null;
  const codeField = namedField(fields, ROAD_CODE_FIELDS);
  const routeField = namedField(fields, ROUTE_ID_FIELDS, /routeid/i);
  const nameField = namedField(fields, ROAD_NAME_FIELDS);
  if (!codeField && !routeField && !nameField) {
    throw new Error(
      `${def.title} has no road code, route id, or road name column.`,
    );
  }
  // Route id → road code, also used when a segment's own road_code is blank.
  const codes = routeField ? await routeCodeMap() : null;
  const plan = lengthPlan(meta);
  const perUnit = await measureDivisor(def, plan);
  const lengthField = fields.find((field) =>
    /^(lenght_km|length_km|lengthkm)$/i.test(field.name),
  )?.name;
  // Optional numeric score (PCI / IRI) averaged by segment length per road.
  const fieldByName = (name) => {
    const wanted = String(name || "")
      .trim()
      .toLowerCase();
    return wanted
      ? fields.find((field) => field.name.toLowerCase() === wanted) || null
      : null;
  };
  const numericField = fieldByName(options.numericField);
  const pavedField = fieldByName(options.pavedField);
  const outFields = [
    ...new Set(
      [
        codeField,
        routeField,
        nameField,
        value?.name,
        numericField?.name,
        pavedField?.name,
        dualDrain ? drain.lhs.name : null,
        dualDrain ? drain.rhs.name : null,
        widthField?.name,
        speedField?.name,
        lengthField,
        plan.kind === "measure" ? plan.from : null,
        plan.kind === "measure" ? plan.to : null,
      ].filter(Boolean),
    ),
  ].join(",");
  const features = await queryPages(
    def.id,
    {
      where,
      returnGeometry: "false",
      outFields,
      resultRecordCount: "500",
    },
    20,
    def.service || LRS,
  );

  const addBucket = (entry, type, km, side = "") => {
    const label = side ? `${side} · ${type}` : type;
    const key = label.toLowerCase();
    const bucket = entry.byType[key] || { name: label, km: 0, count: 0, side };
    bucket.km += km;
    bucket.count += 1;
    entry.byType[key] = bucket;
  };

  const roads = new Map();
  // Learn route id / road name → road code from segments that carry both, so
  // sections of one road (several route ids) always count as a single road.
  const learnedByRoute = new Map();
  const learnedByName = new Map();
  (features || []).forEach((feature) => {
    const attrs = feature.attributes || {};
    const code = codeField ? String(attrs[codeField] ?? "").trim() : "";
    if (!code) return;
    const routeId = routeField ? String(attrs[routeField] ?? "").trim() : "";
    const name = nameField ? String(attrs[nameField] ?? "").trim() : "";
    if (routeId && !learnedByRoute.has(routeKey(routeId)))
      learnedByRoute.set(routeKey(routeId), code);
    if (name && !learnedByName.has(routeKey(name)))
      learnedByName.set(routeKey(name), code);
  });
  // One OBJECTID → one count on its road (never tally the same segment twice).
  const seenSegments = new Set();
  (features || []).forEach((feature) => {
    const attrs = feature.attributes || {};
    const routeId = routeField ? String(attrs[routeField] ?? "").trim() : "";
    const name = nameField ? String(attrs[nameField] ?? "").trim() : "";
    const code = (
      (codeField ? String(attrs[codeField] ?? "").trim() : "") ||
      (routeId ? learnedByRoute.get(routeKey(routeId)) || "" : "") ||
      (codes && routeId ? codes.get(routeKey(routeId)) || "" : "") ||
      (name ? learnedByName.get(routeKey(name)) || "" : "")
    ).trim();
    const key = code || routeId || name;
    if (!key) return;
    const oid =
      attributeOf(attrs, "objectid") ??
      attributeOf(attrs, "OBJECTID") ??
      attributeOf(attrs, "fid");
    const segmentKey =
      oid != null && String(oid).trim() !== ""
        ? `${routeKey(key)}:${String(oid).trim()}`
        : "";
    if (segmentKey && seenSegments.has(segmentKey)) return;
    if (segmentKey) seenSegments.add(segmentKey);
    let km = Number(attributeOf(attrs, lengthField));
    if (!(Number.isFinite(km) && km > 0) && plan.kind === "measure") {
      const from = Number(attributeOf(attrs, plan.from));
      const to = Number(attributeOf(attrs, plan.to));
      if (Number.isFinite(from) && Number.isFinite(to)) {
        km = Math.abs(to - from) / perUnit;
      }
    }
    if (!Number.isFinite(km) || km < 0) km = 0;
    // Prefer road_code so route-id aliases of the same road merge into one row.
    const id = routeKey(code || key);
    const entry = roads.get(id) || {
      key: code || key,
      code: code || key,
      name,
      label: code || name || routeId || key,
      segments: 0,
      totalKm: 0,
      byType: {},
      speedKmSum: 0,
      speedLen: 0,
      avgSpeed: null,
      scoreSum: 0,
      scoreLen: 0,
      pavedKm: 0,
      surfaceKm: 0,
    };
    if (name && !entry.name) entry.name = name;
    if (code && !entry.code) entry.code = code;
    entry.segments += 1;
    entry.totalKm += km;
    if (options.numericField && km > 0) {
      const score = segmentScore(
        numericField ? attributeOf(attrs, numericField.name) : null,
        value?.name ? attributeOf(attrs, value.name) : null,
      );
      if (Number.isFinite(score)) {
        entry.scoreSum += score * km;
        entry.scoreLen += km;
      }
    }
    if (pavedField && km > 0) {
      const surface = String(attributeOf(attrs, pavedField.name) ?? "")
        .trim()
        .toLowerCase();
      if (surface) {
        entry.surfaceKm += km;
        if (surface === "paved") entry.pavedKm += km;
      }
    }

    if (dualDrain) {
      const lhs = typeName(
        def.id,
        attributeOf(attrs, drain.lhs.name),
        drain.lhs.name,
      );
      const rhs = typeName(
        def.id,
        attributeOf(attrs, drain.rhs.name),
        drain.rhs.name,
      );
      addBucket(entry, lhs, km, "LHS");
      addBucket(entry, rhs, km, "RHS");
    } else if (def.id === 3) {
      const type =
        carriagewayType(attrs) ||
        typeName(def.id, attributeOf(attrs, value?.name), value?.name);
      addBucket(entry, type, km);
    } else {
      const rawType = value?.name ? attributeOf(attrs, value.name) : "";
      const type = typeName(def.id, rawType, value?.name || "");
      addBucket(entry, type, km);
    }

    if (speedField?.name) {
      const speed = Number(
        String(attributeOf(attrs, speedField.name) ?? "").match(
          /-?\d+(?:\.\d+)?/,
        )?.[0],
      );
      if (Number.isFinite(speed) && km > 0) {
        entry.speedKmSum += speed * km;
        entry.speedLen += km;
      }
    }
    roads.set(id, entry);
  });

  return [...roads.values()]
    .map((road) => ({
      ...road,
      avgSpeed:
        road.speedLen > 0 ? Math.round(road.speedKmSum / road.speedLen) : null,
      // Σ(score × segment km) / Σ segment km — each segment weighted by its share of the road.
      avgScore: road.scoreLen > 0 ? road.scoreSum / road.scoreLen : null,
      paved: road.surfaceKm > 0 ? road.pavedKm * 2 >= road.surfaceKm : null,
    }))
    .sort((a, b) => b.totalKm - a.totalKm);
}

/** Road code and its route ids for a picked road (code, route id, or name). */
export async function resolveRoad(key) {
  const text = String(key || "").trim();
  const routes = await loadRouteCatalog().catch(() => []);
  const needle = routeKey(text);
  const hits = routes.filter(
    (route) => routeKey(route.code) === needle || routeKey(route.id) === needle,
  );
  return {
    key: text,
    code: hits.find((route) => route.code)?.code || text,
    ids: hits.map((route) => route.id),
  };
}

const sqlText = (value) => `'${String(value ?? "").replace(/'/g, "''")}'`;

/** WHERE clause that picks one road on a layer, or null when it has no road column. */
function roadWhere(fields, road) {
  const typeOf = (name) =>
    fields.find((field) => field.name === name)?.type || "";
  const numeric = (name) =>
    /Integer|Double|Single|Small|OID/i.test(typeOf(name));
  const codeField = namedField(fields, ROAD_CODE_FIELDS);
  const routeField = namedField(fields, ROUTE_ID_FIELDS, /routeid/i);
  const nameField = namedField(fields, ROAD_NAME_FIELDS);
  const parts = [];
  if (codeField && !numeric(codeField)) {
    parts.push(`UPPER(${codeField}) = ${sqlText(road.code.toUpperCase())}`);
  }
  if (routeField) {
    const ids = road.ids.length ? road.ids : [road.key];
    const usable = numeric(routeField)
      ? ids.filter((id) => /^-?\d+(\.\d+)?$/.test(id))
      : ids;
    if (usable.length) {
      const list = usable
        .slice(0, 200)
        .map((id) => (numeric(routeField) ? id : sqlText(id)))
        .join(",");
      parts.push(`${routeField} IN (${list})`);
    }
  }
  if (!parts.length && nameField) {
    parts.push(`UPPER(${nameField}) = ${sqlText(road.key.toUpperCase())}`);
  }
  return parts.length ? `(${parts.join(" OR ")})` : null;
}

/** Road centreline as one simplified polyline (web mercator), for spatial counts. */
async function roadLine(road) {
  const meta = await layerMeta(ROAD_ID);
  const where = roadWhere(meta.fields || [], road);
  if (!where) return null;
  const data = await queryRaw(ROAD_ID, {
    where,
    returnGeometry: "true",
    outFields: "",
    outSR: "102100",
    maxAllowableOffset: "25",
    geometryPrecision: "0",
    resultRecordCount: "200",
  });
  const paths = (data.features || []).flatMap(
    (feature) => feature.geometry?.paths || [],
  );
  return paths.length ? { paths, spatialReference: { wkid: 102100 } } : null;
}

async function countNearLine(def, line, extraWhere) {
  const { token } = await signInToLrs();
  const body = new URLSearchParams({
    f: "json",
    token,
    where: extraWhere || "1=1",
    geometry: JSON.stringify(line),
    geometryType: "esriGeometryPolyline",
    inSR: "102100",
    spatialRel: "esriSpatialRelIntersects",
    distance: String(SNAP_METERS),
    units: "esriSRUnit_Meter",
    returnCountOnly: "true",
  });
  const response = await fetch(
    `${devUrl(def.service || LRS)}/${def.id}/query`,
    {
      method: "POST",
      body,
      signal: AbortSignal.timeout(30000),
    },
  );
  if (!response.ok) throw new Error(`Query failed ${response.status}`);
  const data = await response.json();
  if (data.error) throw new Error(data.error.message || "Query failed");
  return Number(data.count) || 0;
}

/**
 * Everything on one road: point asset counts and each line event's segments
 * (from/to km and category), optionally inside one boundary.
 */
export async function loadRoadProfile(
  key,
  levelId = "",
  areaName = "",
  options = {},
) {
  const road = await resolveRoad(key);
  let linePromise = null;
  const centreline = () => (linePromise ||= roadLine(road).catch(() => null));
  const pavementDim = String(options.pavementField || "paved_band").trim();
  const drainageDim = String(options.drainageMode || "type").trim();
  const layers = LRS_LAYER_DEFS.filter(
    (def) => (def.kind === "point" || def.kind === "line") && !def.route,
  );
  const results = await Promise.all(
    layers.map(async (def) => {
      try {
        const meta = await layerMeta(def.id, def.service || LRS);
        const fields = meta.fields || [];
        const area =
          levelId && areaName ? await assetField(def, levelId) : null;
        const areaWhere = area
          ? whereEquals(area.name, areaName, area.type)
          : "";
        const clause = roadWhere(fields, road);
        if (def.kind === "point") {
          if (clause) {
            const where = areaWhere ? `${clause} AND ${areaWhere}` : clause;
            const data = await queryRaw(
              def.id,
              { where, returnCountOnly: "true" },
              def.service || LRS,
            );
            return { id: def.id, count: Number(data.count) || 0, by: "road" };
          }
          // No road column: count what sits within snapping distance of the road.
          const line = await centreline();
          if (!line) return { id: def.id, count: null };
          return {
            id: def.id,
            count: await countNearLine(def, line, areaWhere),
            by: "near",
          };
        }
        if (!clause) return { id: def.id, count: null, segments: [] };
        const where = areaWhere ? `${clause} AND ${areaWhere}` : clause;
        // Pavement strip follows Category / Type / Surface / PCI like the analysis chart.
        let value = valueFieldOf(meta, def);
        if (def.id === PAVEMENT_LAYER_ID) {
          const spec =
            pavementDim === "paved_band"
              ? PAVEMENT_CATEGORY
              : PAVEMENT_FIELD_SPECS[pavementDim] || PAVEMENT_CATEGORY;
          const override = String(spec?.field || "").trim();
          if (override) {
            value = fields.find(
              (field) => field.name.toLowerCase() === override.toLowerCase(),
            ) || { name: override, type: "esriFieldTypeString" };
          }
        }
        const drain =
          def.id === 6 ? drainagePair(fields, drainageDim || "type") : null;
        const routeField = namedField(fields, ROUTE_ID_FIELDS, /routeid/i);
        const oidField =
          fields.find((field) => field.type === "esriFieldTypeOID")?.name ||
          "OBJECTID";
        const widthField = fields.find((field) =>
          /^width(_m|m)?$/i.test(field.name),
        );
        const plan = lengthPlan(meta);
        const perUnit = await measureDivisor(def, plan);
        const lengthField = fields.find((field) =>
          /^(lenght_km|length_km|lengthkm)$/i.test(field.name),
        )?.name;
        const measured = plan.kind === "measure";
        const outFields = [
          ...new Set(
            [
              oidField,
              routeField,
              value?.name,
              drain?.lhs?.name,
              drain?.rhs?.name,
              widthField?.name,
              lengthField,
              measured ? plan.from : null,
              measured ? plan.to : null,
            ].filter(Boolean),
          ),
        ].join(",");
        const features = await queryPages(
          def.id,
          {
            where,
            returnGeometry: "false",
            outFields,
            resultRecordCount: "500",
            ...(measured ? { orderByFields: plan.from } : {}),
          },
          10,
          def.service || LRS,
        );
        const segments = [];
        (features || []).forEach((feature) => {
          const attrs = feature.attributes || {};
          const from = measured
            ? Number(attributeOf(attrs, plan.from)) / perUnit
            : NaN;
          const to = measured
            ? Number(attributeOf(attrs, plan.to)) / perUnit
            : NaN;
          let km = Number(attributeOf(attrs, lengthField));
          if (
            !(Number.isFinite(km) && km > 0) &&
            Number.isFinite(from) &&
            Number.isFinite(to)
          ) {
            km = Math.abs(to - from);
          }
          const objectId = Number(attributeOf(attrs, oidField));
          const base = {
            objectId: Number.isFinite(objectId) ? objectId : null,
            route: routeField ? String(attrs[routeField] ?? "").trim() : "",
            from: Number.isFinite(from) ? Math.min(from, to) : null,
            to: Number.isFinite(to) ? Math.max(from, to) : null,
            km: Number.isFinite(km) && km > 0 ? km : 0,
          };
          if (drain?.lhs && drain?.rhs) {
            const lhs = typeName(
              def.id,
              attributeOf(attrs, drain.lhs.name),
              drain.lhs.name,
            );
            const rhs = typeName(
              def.id,
              attributeOf(attrs, drain.rhs.name),
              drain.rhs.name,
            );
            segments.push({ ...base, type: `LHS · ${lhs}`, side: "LHS" });
            segments.push({ ...base, type: `RHS · ${rhs}`, side: "RHS" });
            return;
          }
          let type = "No data";
          if (def.id === 3) {
            type =
              carriagewayType(attrs) ||
              typeName(
                def.id,
                value?.name ? attributeOf(attrs, value.name) : "",
                value?.name || "",
              );
          } else {
            type = typeName(
              def.id,
              value?.name ? attributeOf(attrs, value.name) : "",
              value?.name || "",
            );
          }
          segments.push({ ...base, type });
        });
        const groups = new Map();
        segments.forEach((segment) => {
          const entry = groups.get(segment.type) || {
            name: segment.type,
            count: 0,
            km: 0,
          };
          entry.count += 1;
          entry.km += segment.km;
          groups.set(segment.type, entry);
        });
        return {
          id: def.id,
          count: segments.length,
          segments,
          groups: [...groups.values()].sort((a, b) => b.km - a.km),
        };
      } catch (reason) {
        return { id: def.id, count: null, error: reason?.message || "" };
      }
    }),
  );
  return {
    ...road,
    layers: Object.fromEntries(results.map((item) => [item.id, item])),
  };
}

const EDIT_SKIP =
  /^(objectid|fid|globalid|shape|shape_length|shape_area|st_area|st_length|gdb_|created_user|created_date|last_edited_user|last_edited_date)$/i;

/** Editable columns for a layer, taken from its table. */
export async function layerFields(def) {
  const meta = await layerMeta(def.id, def.service || LRS);
  const fields = (meta.fields || []).filter(
    (field) =>
      field.type !== "esriFieldTypeGeometry" &&
      field.type !== "esriFieldTypeOID" &&
      !EDIT_SKIP.test(field.name),
  );
  const oidField =
    (meta.fields || []).find((field) => field.type === "esriFieldTypeOID")
      ?.name || "OBJECTID";
  return { fields, oidField };
}

/** Province through village for a point, from the village boundary that contains it. */
export async function adminAt(longitude, latitude) {
  if (!Number.isFinite(longitude) || !Number.isFinite(latitude)) return null;
  const data = await queryFeatures(
    4,
    {
      geometry: JSON.stringify({
        x: longitude,
        y: latitude,
        spatialReference: { wkid: 4326 },
      }),
    geometryType: "esriGeometryPoint",
    inSR: "4326",
    spatialRel: "esriSpatialRelIntersects",
    outFields: "province,district,sector,cell,village",
    returnGeometry: "false",
    resultRecordCount: "1",
    },
    2,
    ADMIN,
  );
  const attributes = data.features[0]?.attributes;
  if (!attributes) return null;
  const text = (name) => String(attributes[name] ?? "").trim();
  return {
    province: text("province"),
    district: text("district"),
    sector: text("sector"),
    cell: text("cell"),
    village: text("village"),
  };
}

/** One feature, with every column, ready to edit. */
export async function loadFeature(def, oid) {
  const { oidField } = await layerFields(def);
  const service = def.service || LRS;
  const data = await queryFeatures(
    def.id,
    {
    where: `${oidField} = ${Number(oid)}`,
    outFields: "*",
    returnGeometry: "true",
    outSR: "4326",
    },
    2,
    service,
  );
  return data.features[0] || null;
}

function editPayloadSummary(payload) {
  const summary = {};
  Object.entries(payload).forEach(([key, value]) => {
    try {
      const features = JSON.parse(value);
      summary[key] = (Array.isArray(features) ? features : [features]).map(
        (feature) => ({
        attributes: feature.attributes || null,
          geometry: !feature.geometry
            ? null
            : feature.geometry.x != null
              ? {
                  type: "point",
                  x: feature.geometry.x,
                  y: feature.geometry.y,
                  wkid: feature.geometry.spatialReference?.wkid,
                }
              : {
                  type: "polyline",
                  vertices: feature.geometry.paths?.[0]?.length || 0,
                  wkid: feature.geometry.spatialReference?.wkid,
                },
        }),
      );
    } catch {
      summary[key] = String(value).slice(0, 500);
    }
  });
  return summary;
}

function editErrorText(data, status) {
  const lines = [];
  const top = data?.error;
  if (top?.message) lines.push(top.message);
  const details = top?.details;
  if (Array.isArray(details))
    lines.push(...details.map((item) => String(item)));
  else if (details) lines.push(String(details));
  const results = [
    ...(data?.addResults || []),
    ...(data?.updateResults || []),
    ...(data?.deleteResults || []),
  ];
  results.forEach((result, index) => {
    if (!result || result.success !== false) return;
    const error = result.error || {};
    const description = error.description || error.message;
    if (description) lines.push(`Feature ${index + 1}: ${description}`);
    if (error.code != null)
      lines.push(
        `code ${error.code}${error.extendedCode != null ? ` (${error.extendedCode})` : ""}`,
      );
    if (Array.isArray(error.details))
      lines.push(...error.details.map((item) => String(item)));
  });
  if (!lines.length)
    lines.push(
      status
        ? `The edit was rejected (HTTP ${status}).`
        : "The edit was rejected.",
    );
  return [...new Set(lines.filter(Boolean))].join("\n");
}

async function applyEdits(def, payload) {
  assertCanEdit();
  const service = def.service || LRS;
  const url = `${service}/${def.id}/applyEdits`;
  const response = await portalPost(url, {
    rollbackOnFailure: "true",
    ...payload,
  });
  const text = await response.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    console.error("[LRS] applyEdits returned non-JSON", {
      layer: `${def.title || ""} (${def.id})`,
      url,
      status: response.status,
      body: text.slice(0, 2000),
      sent: editPayloadSummary(payload),
    });
    throw new Error(
      `The server did not return JSON (HTTP ${response.status}).`,
    );
  }
  const failed =
    data?.error ||
    [
      ...(data?.addResults || []),
      ...(data?.updateResults || []),
      ...(data?.deleteResults || []),
    ].some((result) => result && result.success === false);
  if (!response.ok || failed) {
    let layerInfo = null;
    try {
      const meta = await layerMeta(def.id, service);
      layerInfo = {
        geometryType: meta.geometryType,
        hasZ: meta.hasZ,
        hasM: meta.hasM,
        spatialReference: meta.spatialReference,
        capabilities: meta.capabilities,
      };
    } catch (error) {
      layerInfo = { metaError: error.message };
    }
    const message = editErrorText(data, response.status);
    console.error("[LRS] applyEdits failed", {
      layer: `${def.title || ""} (${def.id})`,
      url,
      status: response.status,
      message,
      response: data,
      sent: editPayloadSummary(payload),
      layerInfo,
    });
    throw new Error(message);
  }
  return data;
}

function measureSpan(attributes) {
  const read = (pattern) => {
    const entry = Object.entries(attributes || {}).find(([name]) =>
      pattern.test(name),
    );
    const value = entry ? Number(entry[1]) : NaN;
    return Number.isFinite(value) ? value : null;
  };
  const from = read(/^(frommeasure|from_measure|fromm|beginmeasure)$/i);
  const to = read(/^(tomeasure|to_measure|tom|endmeasure)$/i);
  const measure = read(/^measure$/i);
  if (from != null || to != null)
    return { from: from ?? to ?? 0, to: to ?? from ?? 0 };
  if (measure != null) return { from: measure, to: measure };
  return { from: 0, to: 0 };
}

/** Z-aware layers reject a shape that has no z. Measures are added the same way when the layer stores them. */
function enrichGeometry(geometry, meta, attributes) {
  if (!geometry) return geometry;
  const hasZ = Boolean(meta?.hasZ);
  const hasM = Boolean(meta?.hasM);
  if (!hasZ && !hasM) return geometry;
  const span = measureSpan(attributes);
  if (geometry.x != null && geometry.y != null) {
    const point = { ...geometry };
    if (hasZ) point.z = Number.isFinite(geometry.z) ? geometry.z : 0;
    if (hasM) point.m = Number.isFinite(geometry.m) ? geometry.m : span.from;
    return point;
  }
  if (!geometry.paths) return geometry;
  const line = { ...geometry };
  if (hasZ) line.hasZ = true;
  if (hasM) line.hasM = true;
  line.paths = geometry.paths.map((path) => {
    const lengths = [0];
    for (let i = 1; i < path.length; i += 1)
      lengths.push(lengths[i - 1] + haversineKm(path[i - 1], path[i]));
    const total = lengths[lengths.length - 1] || 1;
    return path.map((vertex, index) => {
      const along =
        span.from + (span.to - span.from) * (lengths[index] / total);
      const z = Number.isFinite(vertex[2]) ? vertex[2] : 0;
      if (hasZ && hasM) return [vertex[0], vertex[1], z, along];
      if (hasZ) return [vertex[0], vertex[1], z];
      return [vertex[0], vertex[1], along];
    });
  });
  return line;
}

/** Write attribute changes back to the feature table. */
export function updateFeature(def, attributes) {
  return applyEdits(def, { updates: JSON.stringify([{ attributes }]) });
}

const MERGE_GAP_KM = 0.05;

function featureOid(attributes) {
  const entry = Object.entries(attributes || {}).find(([name]) =>
    /^objectid$|^oid$/i.test(name),
  );
  const value = entry ? Number(entry[1]) : NaN;
  return Number.isFinite(value) ? value : null;
}

function eventTypeKey(layerId, attributes) {
  const rule = VALUE_COLORS[layerId];
  if (!rule || !attributes) return "";
  const wanted = normName(rule.field);
  const field = Object.keys(attributes).find((key) => normName(key) === wanted);
  if (
    !field ||
    attributes[field] == null ||
    String(attributes[field]).trim() === ""
  )
    return "";
  return colorKey(attributes[field]);
}

function typeTokens(raw, field) {
  const tokens = new Set();
  const add = (value) => {
    const token = colorKey(value);
    if (token) tokens.add(token);
  };
  add(raw);
  const match = (field?.domain?.codedValues || []).find(
    (item) =>
      String(item.code) === String(raw) ||
      colorKey(item.name) === colorKey(raw) ||
      colorKey(item.code) === colorKey(raw),
  );
  if (match) {
    add(match.code);
    add(match.name);
  }
  return tokens;
}

function typeLabel(raw, field) {
  const match = (field?.domain?.codedValues || []).find(
    (item) =>
      String(item.code) === String(raw) ||
      colorKey(item.name) === colorKey(raw) ||
      colorKey(item.code) === colorKey(raw),
  );
  return match?.name ? String(match.name) : String(raw ?? "").trim();
}

/** Same-value line events that touch this new stretch, ready to become one segment. */
export function lineMergePlan(def, attributes, events, typeField, from, to) {
  const rule = VALUE_COLORS[def?.id];
  if (!rule || def.kind !== "line" || def.route) return null;
  if (!(Number(to) > Number(from))) return null;
  const raw = typeField ? attributes?.[typeField.name] : null;
  if (raw == null || String(raw).trim() === "") return null;
  const tokens = typeTokens(raw, typeField);
  if (!tokens.size) return null;
  const candidates = (events || []).filter(
    (item) =>
      item.layerId === def.id &&
      item.oid != null &&
      item.to - item.from > 0.02 &&
      tokens.has(colorKey(item.typeKey || item.name)),
  );
  const taken = [];
  let lo = Number(from);
  let hi = Number(to);
  let grew = true;
  while (grew) {
    grew = false;
    candidates.forEach((item) => {
      if (taken.includes(item)) return;
      if (item.to < lo - MERGE_GAP_KM || item.from > hi + MERGE_GAP_KM) return;
      taken.push(item);
      lo = Math.min(lo, item.from);
      hi = Math.max(hi, item.to);
      grew = true;
    });
  }
  if (!taken.length) return null;
  const keeper = [...taken].sort(
    (a, b) => b.to - b.from - (a.to - a.from) || a.oid - b.oid,
  )[0];
  return {
    from: lo,
    to: hi,
    keeper,
    remove: taken.filter((item) => item.oid !== keeper.oid),
    label: typeLabel(raw, typeField),
  };
}

/** Extend the existing same-value line and drop the extra pieces. */
export async function mergeMatchingLine(
  def,
  attributes,
  route,
  events,
  typeField,
) {
  const span = measureSpan(attributes);
  const plan = lineMergePlan(
    def,
    attributes,
    events,
    typeField,
    span.from,
    span.to,
  );
  if (!plan || !route?.vertices?.length) return null;
  const slice = sliceVertices(
    route.vertices,
    route.measures,
    plan.from,
    plan.to,
  );
  if (slice.length < 2) return null;
  const meta = await layerMeta(def.id, def.service || LRS);
  const oidField =
    (meta.fields || []).find((field) => field.type === "esriFieldTypeOID")
      ?.name || "OBJECTID";
  const fromName = Object.keys(attributes).find((name) =>
    /^(frommeasure|from_measure|fromm|beginmeasure)$/i.test(name),
  );
  const toName = Object.keys(attributes).find((name) =>
    /^(tomeasure|to_measure|tom|endmeasure)$/i.test(name),
  );
  const next = { [oidField]: plan.keeper.oid };
  if (fromName) next[fromName] = Number(plan.from.toFixed(3));
  if (toName) next[toName] = Number(plan.to.toFixed(3));
  const geometry = enrichGeometry(
    { paths: [slice], spatialReference: { wkid: 4326 } },
    meta,
    { ...attributes, ...next },
  );
  const payload = { updates: JSON.stringify([{ attributes: next, geometry }]) };
  if (plan.remove.length)
    payload.deletes = plan.remove.map((item) => item.oid).join(",");
  await applyEdits(def, payload);
  return plan;
}

/** Insert a new row, with a point or a line along the route. */
export async function addFeature(def, attributes, geometry) {
  const meta = await layerMeta(def.id, def.service || LRS);
  return applyEdits(def, {
    adds: JSON.stringify([
      { attributes, geometry: enrichGeometry(geometry, meta, attributes) },
    ]),
  });
}

/** One visible layer inside the current view, not the whole country. */
export async function loadLayerInExtent(def, extent) {
  const service = def.service || LRS;
  const meta = await layerMeta(def.id, service);
  const routeField = namedField(meta.fields || [], ROUTE_FIELDS, /routeid/i);
  const features = await queryPages(
    def.id,
    extentParams(extent, def.kind),
    1,
    service,
  );
  return { id: def.id, features, routeField, def };
}

export const routeKey = (value) =>
  String(value ?? "")
    .trim()
    .toUpperCase()
    .replace(/[\s_-]+/g, "");
const hasGeometry = (feature) => flattenPaths(feature.geometry).length > 0;

export async function loadRouteCatalog() {
  const { routeField, codeField } = await roadFields();
  if (!routeField) throw new Error("Road Network has no route id field");
  const features = await queryPages(ROAD_ID, {
    where: "1=1",
    outFields: [routeField, codeField].filter(Boolean).join(","),
    returnGeometry: "false",
    resultRecordCount: "1000",
  });
  const byId = new Map();
  features.forEach((feature) => {
    const id = String(feature.attributes[routeField] ?? "").trim();
    if (!id || /[{}]/.test(id)) return;
    const key = routeKey(id);
    if (byId.has(key)) return;
    const code = codeField
      ? String(feature.attributes[codeField] ?? "").trim()
      : "";
    byId.set(key, {
      id,
      code,
      trajectory: code || "Road Network",
      roadClass: "Road Network",
      routeField,
      drawn: true,
    });
  });
  return [...byId.values()].sort((a, b) =>
    a.id.localeCompare(b.id, undefined, { numeric: true }),
  );
}

export async function loadRoute(routeId) {
  const { routeField, routeType, codeField } = await roadFields();
  if (!routeField) throw new Error("Road Network has no route id field");
  const features = (
    await queryPages(ROAD_ID, {
    where: whereEquals(routeField, routeId, routeType),
    outFields: "*",
    returnGeometry: "true",
    returnTrueCurves: "true",
    resultRecordCount: "200",
    })
  ).filter(hasGeometry);
  if (!features.length)
    throw new Error(
      `Route ${String(routeId).trim()} has no Road Network geometry to draw or measure.`,
    );
  const route = buildRoute(features);
  if (!(route.lengthKm > 0))
    throw new Error(
      `Route ${String(routeId).trim()} geometry has zero length.`,
    );
  const code = codeField
    ? features.map((feature) => feature.attributes[codeField]).find(Boolean)
    : "";
  return {
    ...route,
    id: routeId,
    trajectory: code ? String(code) : "Road Network",
    roadClass: "Road Network",
    features,
    geometries: features.map((feature) => feature.geometry).filter(Boolean),
    routeField,
    layerId: 3,
  };
}

function routeBox(route, padDeg) {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  route.vertices.forEach(([x, y]) => {
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
  });
  return {
    minX: minX - padDeg,
    minY: minY - padDeg,
    maxX: maxX + padDeg,
    maxY: maxY + padDeg,
  };
}

function nearBox(feature, box) {
  const g = feature.geometry;
  if (!g) return false;
  const first =
    g.x !== undefined
      ? [g.x, g.y]
      : g.paths?.[0]?.[0] || g.curvePaths?.[0]?.[0];
  const at = first ? toLonLat(first[0], first[1]) : null;
  return (
    Boolean(at) &&
    at[0] >= box.minX &&
    at[0] <= box.maxX &&
    at[1] >= box.minY &&
    at[1] <= box.maxY
  );
}

function routeIds(route) {
  return [
    ...new Set(
      [route.id, route.trajectory, route.code]
    .map((value) => String(value ?? "").trim())
        .filter((value) => value && value !== "Road Network"),
    ),
  ];
}

function matchesRoute(feature, routeField, route) {
  if (!routeField) return false;
  const value = routeKey(feature.attributes?.[routeField]);
  if (!value) return false;
  return routeIds(route).some((id) => routeKey(id) === value);
}

function liesOnRoute(feature, route) {
  const paths = flattenPaths(feature.geometry);
  if (!paths.length || !route.vertices?.length) return false;
  return Boolean(lineMeasureSpan(route.vertices, route.measures, paths, 0.15));
}

function pointOnRoute(feature, route) {
  if (feature.geometry?.x === undefined || !route.vertices?.length)
    return false;
  const at = toLonLat(feature.geometry.x, feature.geometry.y);
  return Boolean(at && locateOnRoute(route.vertices, route.measures, at, 0.15));
}

export async function featuresForRoute(def, route) {
  const service = def.service || LRS;
  const meta = await layerMeta(def.id, service);
  const fields = meta.fields || [];
  const routeField = namedField(fields, ROUTE_FIELDS, /routeid/i);
  const routeType =
    fields.find((field) => field.name === routeField)?.type || "";
  const fromField = namedField(fields, FROM_FIELDS);
  const toField = namedField(fields, TO_FIELDS);
  const layer = {
    id: def.id,
    name: def.title,
    features: [],
    fields,
    routeField,
    fromField,
    toField,
    def,
  };
  const geometry = {
    outFields: "*",
    returnGeometry: "true",
    outSR: "4326",
    geometryPrecision: "5",
    resultRecordCount: "500",
  };
  const lineEvent = def.kind === "line" && !def.route;
  if (routeField) {
    const where = routeIds(route)
      .map((id) => whereEquals(routeField, id, routeType))
      .join(" OR ");
    if (where) {
      layer.features = (
        await queryPages(def.id, { ...geometry, where }, 8, service)
      ).filter(
        (feature) =>
          matchesRoute(feature, routeField, route) ||
          !String(feature.attributes?.[routeField] ?? "").trim(),
      );
    }
  }
  if (def.snap && route.vertices?.length) {
    const box = routeBox(route, 0.006);
    const seen = new Set(
      layer.features.map(
        (feature) =>
          feature.attributes?.OBJECTID ?? feature.attributes?.objectid,
      ),
    );
    const extra = await queryPages(
      def.id,
      {
      ...geometry,
      where: "1=1",
        geometry: JSON.stringify({
          xmin: box.minX,
          ymin: box.minY,
          xmax: box.maxX,
          ymax: box.maxY,
          spatialReference: { wkid: 4326 },
        }),
      geometryType: "esriGeometryEnvelope",
      inSR: "4326",
      spatialRel: "esriSpatialRelIntersects",
      },
      2,
      service,
    );
    extra.forEach((feature) => {
      const oid = feature.attributes?.OBJECTID ?? feature.attributes?.objectid;
      if (seen.has(oid)) return;
      if (
        matchesRoute(feature, routeField, route) ||
        pointOnRoute(feature, route)
      ) {
        layer.features.push(feature);
        seen.add(oid);
      }
    });
  }
  if (lineEvent && !layer.features.length && route.vertices?.length) {
    const box = routeBox(route, 0.004);
    layer.features = (
      await queryPages(
        def.id,
        {
      ...geometry,
      where: "1=1",
          geometry: JSON.stringify({
            xmin: box.minX,
            ymin: box.minY,
            xmax: box.maxX,
            ymax: box.maxY,
            spatialReference: { wkid: 4326 },
          }),
      geometryType: "esriGeometryEnvelope",
      inSR: "4326",
      spatialRel: "esriSpatialRelIntersects",
        },
        3,
        service,
      )
    ).filter(
      (feature) =>
        matchesRoute(feature, routeField, route) || liesOnRoute(feature, route),
    );
  }
  if (
    !lineEvent &&
    !def.snap &&
    !layer.features.length &&
    route.vertices?.length
  ) {
    const box = routeBox(route, 0.01);
    layer.features = (
      await queryPages(
        def.id,
        {
      ...geometry,
      where: "1=1",
          geometry: JSON.stringify({
            xmin: box.minX,
            ymin: box.minY,
            xmax: box.maxX,
            ymax: box.maxY,
            spatialReference: { wkid: 4326 },
          }),
      geometryType: "esriGeometryEnvelope",
      inSR: "4326",
      spatialRel: "esriSpatialRelIntersects",
        },
        2,
        service,
      )
    ).filter((feature) => nearBox(feature, box));
  }
  return layer;
}

export async function loadEvents(route) {
  const maxKm = SNAP_METERS / 1000;
  const events = [];
  const mapLayers = [];
  const defs = LRS_LAYER_DEFS.filter(
    (def) => !def.route && def.chart !== false,
  );
  const layers = await Promise.all(
    defs.map((def) =>
      featuresForRoute(def, route).catch((error) => {
    console.error(def.title, error);
    failedLayers.add(def.title);
        return {
          id: def.id,
          name: def.title,
          features: [],
          fields: [],
          routeField: null,
          fromField: null,
          toField: null,
          def,
        };
      }),
    ),
  );

  for (const layer of layers) {
    const features = layer.features;
    mapLayers.push({ id: layer.id, title: layer.name });
    features.forEach((feature, index) => {
      const name =
        layer.id === 14
        ? String(maxSpeedValue(feature.attributes))
          : layer.id === 3
            ? carriagewayType(feature.attributes) || "Carriageway"
            : layer.id === 20
              ? usableLabel(feature.attributes?.road) ||
                usableLabel(feature.attributes?.cell) ||
                "Camera"
              : layer.id === 15
                ? usableLabel(feature.attributes?.traffic_category) ||
                  (feature.attributes?.aadt != null &&
                  feature.attributes.aadt !== ""
                    ? `AADT ${feature.attributes.aadt}`
                    : "Traffic")
                : layer.id === 9
                  ? usableLabel(feature.attributes?.pole_type) ||
                    usableLabel(feature.attributes?.pole_structure) ||
                    "MV Support"
                  : titleOf(
                      feature.attributes,
                      layer.routeField,
                      layer.def.title,
                    );
      const fromValue = layer.fromField
        ? Number(feature.attributes[layer.fromField])
        : NaN;
      const toRaw = layer.toField
        ? Number(feature.attributes[layer.toField])
        : NaN;
      const toValue = Number.isFinite(toRaw) ? toRaw : fromValue;
      const hasMeasure =
        Number.isFinite(fromValue) &&
        (!layer.def.snap || matchesRoute(feature, layer.routeField, route));
      const lineEvent = layer.def.kind === "line" && !layer.def.route;
      const onRoad = (measure) =>
        pointAtMeasure(route.vertices, route.measures, measure);
      if (hasMeasure) {
        let from = Math.min(fromValue, toValue);
        let to = Math.max(
          fromValue,
          Number.isFinite(toValue) ? toValue : fromValue,
        );
        if (lineEvent) {
          const length = route.lengthKm || 0;
          if (!(length > 0) || to < 0) return;
          if (from > length * 3 && from > 50) {
            const span = lineMeasureSpan(
              route.vertices,
              route.measures,
              flattenPaths(feature.geometry),
              0.15,
            );
            if (!span) return;
            events.push(
              eventRecord(
                layer,
                feature,
                index,
                name,
                span.from,
                span.to,
                onRoad((span.from + span.to) / 2),
              ),
            );
            return;
          }
          from = Math.max(0, Math.min(length, from));
          to = Math.max(from, Math.min(length, to));
        } else {
          const placed = measureInsideRoute(from, route.lengthKm || 0);
          if (placed == null) return;
          from = placed;
          to = placed;
        }
        const midpoint = (from + to) / 2;
        events.push(
          eventRecord(
            layer,
            feature,
            index,
            name,
            from,
            to,
            lineEvent || layer.def.snap
              ? onRoad(midpoint)
              : featurePoint(feature),
          ),
        );
        return;
      }
      if (lineEvent) {
        const span = lineMeasureSpan(
          route.vertices,
          route.measures,
          flattenPaths(feature.geometry),
          maxKm,
        );
        if (!span) return;
        events.push(
          eventRecord(
            layer,
            feature,
            index,
            name,
            span.from,
            span.to,
            onRoad((span.from + span.to) / 2),
          ),
        );
        return;
      }
      if (feature.geometry?.x !== undefined) {
        const locatedPoint = toLonLat(feature.geometry.x, feature.geometry.y);
        if (!locatedPoint) return;
        const hit = locateOnRoute(
          route.vertices,
          route.measures,
          locatedPoint,
          maxKm * 8,
        );
        if (
          !hit ||
          measureInsideRoute(hit.measure, route.lengthKm || 0) == null
        )
          return;
        events.push(
          eventRecord(
            layer,
            feature,
            index,
            name,
            hit.measure,
            hit.measure,
            layer.def.snap ? hit.point : locatedPoint,
            hit.distanceKm * 1000,
          ),
        );
        return;
      }
      const span = lineMeasureSpan(
        route.vertices,
        route.measures,
        flattenPaths(feature.geometry),
        maxKm * 4,
      );
      if (!span) return;
      events.push(
        eventRecord(layer, feature, index, name, span.from, span.to, null),
      );
    });
  }
  return { events, mapLayers };
}

function featurePoint(feature) {
  if (feature.geometry?.x !== undefined)
    return toLonLat(feature.geometry.x, feature.geometry.y);
  const path = flattenPaths(feature.geometry)[0];
  if (path?.length) return path[Math.floor(path.length / 2)];
  return null;
}

const DETAIL_SKIP =
  /globalid|objectid|^fid$|shape|guid|eventid|routeid|route_id|routename|route_name|fromdate|todate|locerror|created|edited|^gdb_|^st_/i;
const DETAIL_FIRST = [
  "severity",
  "probable_cause",
  "vehicle_type",
  "priority",
  "resolved",
  "road",
  "district",
  "sector",
  "cell",
  "village",
  "impacted_category",
  "action_taken",
  "details",
  "accident_id",
];
/** Fields pinned to the top of the selected-event card, per LRS layer id. */
const EVENT_DETAIL_FIELDS = {
  2: [
    {
      label: "Bridge class",
      names: [
        "bridge_class",
        "bridgeclass",
        "br_class",
        "bridge_cls",
        "bridgecls",
        "class",
        "classification",
        "bridge_classification",
      ],
    },
    {
      label: "Bridge name",
      names: [
        "bridge_name",
        "bridgename",
        "br_name",
        "name",
        "asset_name",
        "assetname",
        "structure_name",
      ],
    },
  ],
  9: [
    { label: "Pole type", names: ["pole_type", "poletype"] },
    { label: "Pole structure", names: ["pole_structure", "polestructure"] },
    {
      label: "Dressing",
      names: ["dressing_type_insulator", "dressingtypeinsulator"],
    },
    { label: "Manufacturer", names: ["manifacturer", "manufacturer"] },
  ],
};

/** Point measures past the route end are dropped. Values stored in metres are converted first. */
function measureInsideRoute(measure, lengthKm) {
  if (!Number.isFinite(measure)) return null;
  let value = measure;
  if (lengthKm > 0 && value > lengthKm * 3 && value > 50) value /= 1000;
  if (lengthKm > 0 && (value < -0.005 || value > lengthKm + 0.005)) return null;
  return value;
}

function prettyField(name) {
  return name
    .replace(/_/g, " ")
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^./, (char) => char.toUpperCase());
}

function prettyValue(name, value) {
  if (typeof value === "number") {
    if (/date|time/i.test(name) && !/measure/i.test(name) && value > 1e11)
      return new Date(value).toLocaleString();
    if (/measure/i.test(name)) return `${value.toFixed(3)} km`;
    return Number.isInteger(value)
      ? String(value)
      : String(Number(value.toFixed(3)));
  }
  return String(value).trim();
}

const normName = (text) =>
  String(text)
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");

function findDetail(attributes, names) {
  const byKey = new Map();
  Object.entries(attributes || {}).forEach(([field, value]) => {
    if (
      value === null ||
      value === undefined ||
      String(value).trim() === "" ||
      GUID.test(String(value).trim())
    )
      return;
    const key = normName(field);
    if (key && !byKey.has(key)) byKey.set(key, { field, value });
  });
  for (const name of names) {
    const hit = byKey.get(normName(name));
    if (hit) return hit;
  }
  return null;
}

/** Readable attribute pairs for the selected event, tooltips, and the hover card. */
function detailsOf(attributes, name, layerId) {
  const pinned = [];
  const used = new Set();
  (EVENT_DETAIL_FIELDS[layerId] || []).forEach((spec) => {
    const hit = findDetail(attributes, spec.names);
    if (!hit) return;
    pinned.push([spec.label, prettyValue(hit.field, hit.value)]);
    used.add(normName(hit.field));
  });
  const rest = Object.entries(attributes)
    .filter(
      ([field, value]) =>
        !used.has(normName(field)) &&
        !DETAIL_SKIP.test(field) &&
        value !== null &&
        value !== undefined &&
        String(value).trim() !== "" &&
        String(value).trim() !== name &&
        !GUID.test(String(value).trim()),
    )
    .sort((a, b) => {
      const rank = (field) => {
        const at = DETAIL_FIRST.indexOf(field.toLowerCase());
        return at < 0 ? DETAIL_FIRST.length : at;
      };
      return rank(a[0]) - rank(b[0]);
    })
    .map(([field, value]) => [prettyField(field), prettyValue(field, value)]);
  return [...pinned, ...rest].slice(0, 8);
}

const VALUE_PALETTE = [
  "#60a5fa",
  "#f472b6",
  "#34d399",
  "#fbbf24",
  "#a78bfa",
  "#fb7185",
  "#2dd4bf",
  "#f97316",
  "#94a3b8",
  "#c084fc",
  "#4ade80",
  "#38bdf8",
];

function colorKey(value) {
  if (value === null || value === undefined) return "";
  const text = String(value).trim();
  const speed = /^(\d+(?:\.\d+)?)\s*(?:km\/?h|kph)?$/i.exec(text);
  if (speed) return String(Number(speed[1]));
  return text.toLowerCase().replace(/[_\s-]+/g, " ");
}

/** Stable colour per value for attribute values without a configured colour. */
function paletteColor(seed) {
  let hash = 0;
  for (let i = 0; i < seed.length; i += 1)
    hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  return VALUE_PALETTE[hash % VALUE_PALETTE.length];
}

/** Chart colour key for a line event, such as "40" or "paved". */
export function lineTone(layerId, attributes) {
  const rule = VALUE_COLORS[layerId];
  if (!rule || !attributes) return "";
  const keys = Object.keys(attributes);
  const wanted = normName(rule.field);
  const field =
    keys.find((key) => normName(key) === wanted) ||
    keys.find(
      (key) =>
        normName(key).length > 4 &&
        (normName(key).includes(wanted) || wanted.includes(normName(key))),
    );
  if (
    field &&
    attributes[field] != null &&
    String(attributes[field]).trim() !== ""
  ) {
    const key = colorKey(attributes[field]);
    if (layerId === PAVEMENT_LAYER_ID && key === "paved")
      return pavedShadeRule(attributes)?.key || key;
    return key;
  }
  const numeric = Object.keys(rule.colors).every((key) => /^\d/.test(key));
  const candidates = numeric ? keys.filter((key) => /speed/i.test(key)) : keys;
  for (const key of candidates) {
    const tone = colorKey(attributes[key]);
    if (rule.colors[tone]) return tone;
  }
  return "";
}

/** Paved segment shade rule from pavement_type (or surface_type): asphalt black, concrete near-gray. */
function pavedShadeRule(attributes) {
  const keys = Object.keys(attributes);
  for (const wanted of ["pavementtype", "surfacetype"]) {
    const field = keys.find((key) => normName(key) === wanted);
    const raw = field ? String(attributes[field] ?? "").trim() : "";
    if (!raw) continue;
    const hit = PAVED_TYPE_SHADES.find((item) => item.match.test(raw));
    if (hit) return hit;
  }
  return null;
}

function pavedShade(attributes) {
  return pavedShadeRule(attributes)?.color || null;
}

function valueColor(layerId, attributes) {
  const rule = VALUE_COLORS[layerId];
  if (!rule || !attributes) return null;
  const keys = Object.keys(attributes);
  const wanted = normName(rule.field);
  const field =
    keys.find((key) => normName(key) === wanted) ||
    keys.find(
      (key) =>
        normName(key).length > 4 &&
        (normName(key).includes(wanted) || wanted.includes(normName(key))),
    );
  if (field) {
    const key = colorKey(attributes[field]);
    if (layerId === PAVEMENT_LAYER_ID && key === "paved") {
      const shade = pavedShade(attributes);
      if (shade) return shade;
    }
    const color = rule.colors[key];
    if (color) return color;
  }
  const numeric = Object.keys(rule.colors).every((key) => /^\d/.test(key));
  const candidates = numeric ? keys.filter((key) => /speed/i.test(key)) : keys;
  for (const key of candidates) {
    const color = rule.colors[colorKey(attributes[key])];
    if (color) return color;
  }
  return null;
}

function eventRecord(
  layer,
  feature,
  index,
  name,
  from,
  to,
  point,
  distanceM = 0,
) {
  return {
    id: `${layer.id}-${featureOid(feature.attributes) || index}`,
    oid: featureOid(feature.attributes),
    typeKey: eventTypeKey(layer.id, feature.attributes),
    layerId: layer.id,
    group: layer.def.group,
    title: layer.def.title,
    name,
    shape: layer.def.shape,
    color:
      valueColor(layer.id, feature.attributes) ||
      VALUE_COLORS[layer.id]?.colors[colorKey(name)] ||
      (layer.def.kind === "point"
        ? layer.def.swatch
        : paletteColor(`${layer.id}:${name}`)),
    kind: layer.def.kind === "point" || to - from <= 0.02 ? "point" : "span",
    from,
    to,
    measure: (from + to) / 2,
    point,
    distanceM,
    details: detailsOf(feature.attributes || {}, name, layer.id),
    occurred: occurredAt(feature.attributes),
  };
}

const ACCIDENT_WINDOW_MS = ACCIDENT_WINDOW_DAYS * 24 * 60 * 60 * 1000;
export const ACCIDENT_LAYER =
  LRS_LAYER_DEFS.find((def) => /accident/i.test(def.title))?.id ?? 19;
const HOTSPOT_KM = 1;

function toMillis(value) {
  if (typeof value === "number" && value > 1e11) return value;
  if (typeof value === "string" && value.trim()) {
    const parsed = Date.parse(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return null;
}

/** Accident time from the feature, preferring the incident date over editor tracking. */
function occurredAt(attributes) {
  if (!attributes) return null;
  const score = (name) => {
    const key = name.toLowerCase();
    if (/measure|fromdate|todate/.test(key)) return 0;
    if (/accident|incident|occur/.test(key) && /date|time/.test(key)) return 5;
    if (/^date$|datetime|date_time|timestamp|time_stamp/.test(key)) return 4;
    if (/date|time/.test(key) && !/creat|edit/.test(key)) return 3;
    if (/created_date|creationdate|createdate|create_date/.test(key)) return 2;
    if (/editdate|edited_date|last_edited/.test(key)) return 1;
    return 0;
  };
  const ranked = Object.entries(attributes)
    .map(([name, value]) => ({ value, score: score(name) }))
    .filter((item) => item.score > 0)
    .sort((a, b) => b.score - a.score);
  for (const item of ranked) {
    const ms = toMillis(item.value);
    if (ms) return ms;
  }
  return null;
}

/** Incident time in milliseconds, when the accident feature has one. */
export function accidentTime(attributes) {
  return occurredAt(attributes);
}

/** True when an accident at this time counts (ACCIDENT_WINDOW_DAYS = 0 counts every accident). */
export function accidentInLastMonth(ms, now = Date.now()) {
  if (!(ACCIDENT_WINDOW_MS > 0)) return true;
  return Number.isFinite(ms) && ms >= now - ACCIDENT_WINDOW_MS && ms <= now;
}

function lastMonth(event, now = Date.now()) {
  return (
    event.layerId === ACCIDENT_LAYER && accidentInLastMonth(event.occurred, now)
  );
}

/** Index of the fixed 1 km section (0–1, 1–2 … km from the route start) a measure falls in. */
export function accidentBin(measure, lengthKm = Infinity) {
  if (!Number.isFinite(measure)) return -1;
  const last =
    Number.isFinite(lengthKm) && lengthKm > 0
      ? Math.max(0, Math.ceil(lengthKm / HOTSPOT_KM) - 1)
      : Infinity;
  return Math.max(0, Math.min(last, Math.floor(measure / HOTSPOT_KM)));
}

/**
 * Fixed 1 km sections counted from the route start holding 5–15 accidents
 * (yellow) or more than 15 (red). Sections with fewer stay as points.
 */
export function hotspotSpans(measures, lengthKm = Infinity) {
  const counts = new Map();
  measures.forEach((measure) => {
    const bin = accidentBin(measure, lengthKm);
    if (bin >= 0) counts.set(bin, (counts.get(bin) || 0) + 1);
  });
  return [...counts]
    .filter(([, count]) => count >= 5)
    .sort((a, b) => a[0] - b[0])
    .map(([bin, count]) => ({
      bin,
      from: bin * HOTSPOT_KM,
      to: Math.min(
        Number.isFinite(lengthKm) && lengthKm > 0 ? lengthKm : Infinity,
        (bin + 1) * HOTSPOT_KM,
      ),
      count,
      ...accidentTone(count),
    }));
}

/** True when the measure lies in one of the hot (5+) sections from hotspotSpans. */
export function inHotspot(spans, measure, lengthKm = Infinity) {
  if (!spans?.length) return false;
  const bin = accidentBin(measure, lengthKm);
  return spans.some((span) => span.bin === bin);
}

/** Counted accident events (see ACCIDENT_WINDOW_DAYS) on a route, grouped into hot 1 km sections. */
export function routeHotspots(events, lengthKm = Infinity, now = Date.now()) {
  const accidents = (events || []).filter((event) => lastMonth(event, now));
  const spans = hotspotSpans(
    accidents.map((event) => event.measure),
    lengthKm,
  );
  const hiddenIds = new Set(
    accidents
      .filter((event) => inHotspot(spans, event.measure, lengthKm))
      .map((event) => event.id),
  );
  return { spans, hiddenIds };
}

let accidentHotspotCache = null;

/**
 * Network-wide red/yellow 1 km accident sections for the Overview map. Counted
 * accidents are grouped by route, located on the route geometry, and counted per
 * fixed 1 km section from the route start. Returns the section paths plus the
 * OBJECTIDs of accidents those sections stand in for (to hide as points).
 */
export function loadAccidentHotspots({ refresh = false } = {}) {
  const fresh =
    accidentHotspotCache &&
    Date.now() - accidentHotspotCache.at < 10 * 60 * 1000;
  if (fresh && !refresh) return accidentHotspotCache.promise;
  const promise = (async () => {
    const def = LRS_LAYER_DEFS.find((item) => item.id === ACCIDENT_LAYER);
    if (!def) return { spans: [], hiddenOids: [] };
    const service = def.service || LRS;
    const meta = await layerMeta(def.id, service);
    const routeField = namedField(meta.fields || [], ROUTE_FIELDS, /routeid/i);
    if (!routeField) return { spans: [], hiddenOids: [] };
    const features = await queryPages(
      def.id,
      {
        where: "1=1",
        outFields: "*",
        returnGeometry: "true",
        outSR: "4326",
        resultRecordCount: "1000",
      },
      30,
      service,
    );
    const byRoute = new Map();
    features.forEach((feature) => {
      if (!accidentInLastMonth(occurredAt(feature.attributes))) return;
      const g = feature.geometry;
      if (g?.x === undefined) return;
      const id = String(feature.attributes?.[routeField] ?? "").trim();
      const at = toLonLat(g.x, g.y);
      if (!id || !at) return;
      const key = routeKey(id);
      const entry = byRoute.get(key) || { id, items: [] };
      entry.items.push({ at, oid: featureOid(feature.attributes) });
      byRoute.set(key, entry);
    });
    const candidates = [...byRoute.values()].filter(
      (entry) => entry.items.length >= 5,
    );
  const spans = [];
    const hiddenOids = [];
    const work = async (entry) => {
      let route;
      try {
        route = await loadRoute(entry.id);
      } catch {
        return;
      }
      const hits = entry.items
        .map((item) => {
          const hit = locateOnRoute(
            route.vertices,
            route.measures,
            item.at,
            0.15,
          );
          return hit ? { measure: hit.measure, oid: item.oid } : null;
        })
        .filter(Boolean);
      const routeSpans = hotspotSpans(
        hits.map((hit) => hit.measure),
        route.lengthKm,
      );
      if (!routeSpans.length) return;
      routeSpans.forEach((span) => {
        const path = sliceVertices(
          route.vertices,
          route.measures,
          span.from,
          span.to,
        );
        if (path.length > 1) spans.push({ ...span, routeId: entry.id, path });
      });
      hits.forEach((hit) => {
        if (
          hit.oid != null &&
          inHotspot(routeSpans, hit.measure, route.lengthKm)
        )
          hiddenOids.push(hit.oid);
      });
    };
    const queue = [...candidates];
    await Promise.all(
      Array.from({ length: Math.min(4, queue.length) }, async () => {
        while (queue.length) await work(queue.shift());
      }),
    );
    return { spans, hiddenOids };
  })();
  accidentHotspotCache = { at: Date.now(), promise };
  promise.catch(() => {
    if (accidentHotspotCache?.promise === promise) accidentHotspotCache = null;
  });
  return promise;
}

/** Yellow for 5–15 counted accidents on a stretch, red above 15. */
export function accidentTone(count) {
  if (count > 15)
    return {
      level: "high",
      label: "Above 15",
      color: "#dc2626",
      ink: [220, 38, 38, 1],
    };
  if (count >= 5)
    return {
      level: "watch",
      label: "5 to 15",
      color: "#facc15",
      ink: [250, 204, 21, 1],
    };
  return {
    level: "low",
    label: "Under 5",
    color: "#94a3b8",
    ink: [250, 204, 21, 1],
  };
}

/** Accidents on from–to whose date falls in the last 30 days. */
export function segmentAccidents(events, from, to, now = Date.now()) {
  const items = (events || []).filter(
    (event) =>
      lastMonth(event, now) && event.measure >= from && event.measure <= to,
  );
  return { count: items.length, items, ...accidentTone(items.length) };
}

export function featuresAtMeasure(events, measure, toleranceKm = 0.35) {
  return events.filter((event) => {
    if (event.kind === "span")
      return measure >= event.from && measure <= event.to;
    return Math.abs(event.measure - measure) <= toleranceKm;
  });
}

/** Σ(segment km × speed) / route km. Stretches with no speed limit count as 0. */
export function averageMaxSpeed(events, lengthKm) {
  if (!(lengthKm > 0)) return 0;
  const pieces = (events || [])
    .filter((event) => event.layerId === 14)
    .map((event) => {
      const match = String(event.name ?? "").match(/-?\d+(?:\.\d+)?/);
      const speed = match ? Number(match[0]) : 0;
      return {
        from: Math.max(0, Math.min(lengthKm, Number(event.from) || 0)),
        to: Math.max(0, Math.min(lengthKm, Number(event.to) || 0)),
        speed: Number.isFinite(speed) ? speed : 0,
      };
    })
    .filter((piece) => piece.to > piece.from);
  const cuts = new Set([0, lengthKm]);
  pieces.forEach((piece) => {
    cuts.add(piece.from);
    cuts.add(piece.to);
  });
  const points = [...cuts].sort((a, b) => a - b);
  let weighted = 0;
  for (let i = 0; i < points.length - 1; i += 1) {
    const start = points[i];
    const end = points[i + 1];
    const mid = (start + end) / 2;
    let speed = 0;
    pieces.forEach((piece) => {
      if (mid >= piece.from && mid < piece.to)
        speed = Math.max(speed, piece.speed);
    });
    weighted += speed * (end - start);
  }
  return weighted / lengthKm;
}

/** Point assets and per-value attribute lengths for the stretch from–to of the loaded route. */
export function summariseSegment(events, from, to) {
  const order = (layerId) =>
    LRS_LAYER_DEFS.findIndex((def) => def.id === layerId);
  const points = new Map();
  const spans = new Map();
  events.forEach((event) => {
    if (event.kind !== "span") {
      if (event.measure < from || event.measure > to) return;
      if (event.layerId === ACCIDENT_LAYER && !lastMonth(event)) return;
      const layer = points.get(event.layerId) || {
        layerId: event.layerId,
        title: event.title,
        shape: event.shape,
        color: event.color,
        items: [],
      };
      layer.items.push(event);
      points.set(event.layerId, layer);
      return;
    }
    const overlap = Math.min(to, event.to) - Math.max(from, event.from);
    if (overlap <= 0) return;
    const layer = spans.get(event.layerId) || {
      layerId: event.layerId,
      title: event.title,
      color: event.color,
      byName: new Map(),
    };
    layer.byName.set(event.name, (layer.byName.get(event.name) || 0) + overlap);
    if (!layer.colors) layer.colors = new Map();
    layer.colors.set(event.name, event.color);
    spans.set(event.layerId, layer);
  });
  const pointLayers = [...points.values()]
    .map((layer) => ({
      ...layer,
      items: layer.items.sort((a, b) => a.measure - b.measure),
    }))
    .sort((a, b) => {
      if (a.layerId === ACCIDENT_LAYER) return -1;
      if (b.layerId === ACCIDENT_LAYER) return 1;
      return order(a.layerId) - order(b.layerId);
    });
  const spanLayers = [...spans.values()]
    .map((layer) => {
      const coveredKm = [...layer.byName.values()].reduce(
        (sum, value) => sum + value,
        0,
      );
    const values = [...layer.byName.entries()]
        .map(([name, value]) => ({
          name,
          km: value,
          share: coveredKm ? value / coveredKm : 0,
          color: layer.colors?.get(name) || layer.color,
        }))
      .sort((a, b) => b.km - a.km);
      return {
        layerId: layer.layerId,
        title: layer.title,
        color: layer.color,
        coveredKm,
        values,
      };
    })
    .sort((a, b) => order(a.layerId) - order(b.layerId));
  const accidents = segmentAccidents(events, from, to);
  return {
    lengthKm: to - from,
    pointCount: pointLayers.reduce((sum, layer) => sum + layer.items.length, 0),
    points: pointLayers,
    spans: spanLayers,
    accidents,
  };
}

const roadPaths = new WeakMap();

/** Road Network routes within maxKm of [lon, lat], nearest first, one entry per route id. */
export async function nearestRoads(point, maxKm, limit = 12) {
  const { routeField: field, codeField } = await roadFields();
  const padLat = maxKm / 111;
  const padLon = maxKm / (111 * Math.cos((point[1] * Math.PI) / 180));
  const features = await loadRoadsInExtent({
    xmin: point[0] - padLon,
    ymin: point[1] - padLat,
    xmax: point[0] + padLon,
    ymax: point[1] + padLat,
  }).then((result) => result.features);
  const byRoute = new Map();
  features.forEach((feature) => {
    const id = field ? String(feature.attributes?.[field] ?? "").trim() : "";
    if (!id || !feature.geometry) return;
    let paths = roadPaths.get(feature);
    if (!paths) {
      paths = flattenPaths(feature.geometry);
      roadPaths.set(feature, paths);
    }
    paths.forEach((path) => {
      for (let i = 0; i < path.length - 1; i += 1) {
        const a = path[i];
        const b = path[i + 1];
        if (
          Math.min(a[0], b[0]) - padLon > point[0] ||
          Math.max(a[0], b[0]) + padLon < point[0]
        )
          continue;
        if (
          Math.min(a[1], b[1]) - padLat > point[1] ||
          Math.max(a[1], b[1]) + padLat < point[1]
        )
          continue;
        const proj = projectSegment(a, b, point);
        const distanceKm = haversineKm(point, proj.point);
        if (distanceKm > maxKm) continue;
        const best = byRoute.get(id);
        if (!best || distanceKm < best.distanceKm) {
          const code = codeField
            ? String(feature.attributes[codeField] ?? "").trim()
            : "";
          byRoute.set(id, {
            id,
            code: code && code !== id ? code : "",
            distanceKm,
            point: proj.point,
          });
        }
      }
    });
  });
  return [...byRoute.values()]
    .sort((a, b) => a.distanceKm - b.distanceKm)
    .slice(0, limit);
}
