import { useEffect, useRef, useState } from "react";
import { ADMIN, BUILDING_FOOTPRINT_URL, LAND_PRICE_URL, GEOCODE_KEY, GEOCODE_URL, LRS_LAYER_DEFS, PARCEL_MIN_SCALE, PAVED_TYPE_SHADES, PAVEMENT_LAYER_ID, PARCEL_SERVICES, PARCELS_ROOT, VALUE_COLORS, WATER } from "../../../config";
import { distanceToPathM, insertOnPath, pathLengthM, pointInRing, rectangleRing, simplifyRing } from "../../cost/utils/corridor";
import { flattenPaths, haversineKm, locateOnRoute, pointAtMeasure, sliceVertices, toLonLat } from "../../analysis/utils/geometry";
import { ACCIDENT_LAYER, accidentInLastMonth, accidentTime, featuresForRoute, hotspotSpans, inHotspot, lineTone, loadLayerInExtent, loadRoadsInExtent, prepareRoads, refusePortalDialog, routeHotspots, routeKey, segmentAccidents, signInToLrs } from "../services/lrsService";
import { PMS_COLORS } from "../../pavement/pms";
import { markerSymbol } from "../icons";
import { carriagewaySymbol } from "../lineSymbols";

const MODULES = [
  "esri/Map",
  "esri/views/MapView",
  "esri/layers/FeatureLayer",
  "esri/layers/GraphicsLayer",
  "esri/Graphic",
  "esri/geometry/Polyline",
  "esri/geometry/Point",
  "esri/geometry/Polygon",
  "esri/geometry/geometryEngine",
  "esri/symbols/SimpleLineSymbol",
  "esri/symbols/SimpleMarkerSymbol",
  "esri/symbols/SimpleFillSymbol",
  "esri/symbols/TextSymbol",
  "esri/layers/support/FeatureEffect",
  "esri/layers/support/FeatureFilter",
  "esri/widgets/Search",
  "esri/widgets/Locate",
  "esri/geometry/support/webMercatorUtils",
  "esri/config",
];

const OPEN_AT = { center: [30.0619, -1.9441], scale: 32000 };
const HERE_ZOOM = 18;

function outerRing(polygon) {
  const rings = polygon?.rings || [];
  if (rings.length <= 1) return polygon;
  const areaOf = (ring) => {
    let area = 0;
    for (let index = 0; index < ring.length - 1; index += 1) {
      area += ring[index][0] * ring[index + 1][1] - ring[index + 1][0] * ring[index][1];
    }
    return Math.abs(area);
  };
  const ring = rings.slice().sort((left, right) => areaOf(right) - areaOf(left))[0];
  return { rings: [ring], spatialReference: polygon.spatialReference };
}

function thinPath(path, max = 70) {
  if (path.length <= max) return path;
  const step = Math.ceil(path.length / max);
  const next = [];
  for (let i = 0; i < path.length; i += step) next.push(path[i]);
  const last = path[path.length - 1];
  const end = next[next.length - 1];
  if (end[0] !== last[0] || end[1] !== last[1]) next.push(last);
  return next;
}

function loadModules(names) {
  const withRequire = () => new Promise((resolve, reject) => {
    if (!window.require) {
      reject(new Error("ArcGIS API failed to load"));
      return;
    }
    window.require(names, (...mods) => resolve(mods));
  });

  if (window.require) return withRequire();
  return new Promise((resolve, reject) => {
    window.dojoConfig = { async: true };
    const script = document.createElement("script");
    script.src = "https://js.arcgis.com/4.29/";
    script.onload = () => withRequire().then(resolve, reject);
    script.onerror = () => reject(new Error("ArcGIS API failed to load"));
    document.head.appendChild(script);
  });
}

export function useRoadMap({ mapApi, route, events, cursor, project, activeEvent, hiddenLayerIds, segment, segmentStart, segmentPicking, onSegmentClick, compareRoute, compareEvents, compareCursor, compareEvent, uiPanel, analysis, pickingOrigin, onOrigin, onHoverMeasure, onLeave, onFocusChange, onPickRoute, routeLoadingRef, editing = false, placing = false, planning = false, rivers = false, buildings = false, pavement = false, planDraw = false, planMeasure = false, planVertices = null, planEdit = false, planVertexMode = "move", planWidth = 20, onPlanClick, onPlanFinish, onPlanCommit, planSnapPoint, onEditHit, onEditPlace, placeMarks = null, placeAnchor = null, planReports = null, onParcelPick = null, signedIn = false }) {
  /** A click on a parcel in the reserve reports its key so the table can highlight it. */
  const parcelPickRef = useRef(onParcelPick);
  parcelPickRef.current = onParcelPick;
  const planReportsRef = useRef(planReports);
  planReportsRef.current = planReports;
  const pickRef = useRef(onPickRoute);
  pickRef.current = onPickRoute;
  const busyRef = useRef(routeLoadingRef);
  busyRef.current = routeLoadingRef;
  const originRef = useRef(onOrigin);
  originRef.current = onOrigin;
  const pickingRef = useRef(pickingOrigin);
  pickingRef.current = pickingOrigin;
  const segmentPickRef = useRef(segmentPicking);
  segmentPickRef.current = segmentPicking;
  const segmentClickRef = useRef(onSegmentClick);
  segmentClickRef.current = onSegmentClick;
  const editingRef = useRef(editing);
  editingRef.current = editing;
  const placingRef = useRef(placing);
  placingRef.current = placing;
  const planDrawRef = useRef(planDraw);
  const planMeasureRef = useRef(planMeasure);
  const planEditRef = useRef(planEdit);
  const planVertexModeRef = useRef(planVertexMode);
  const planClickRef = useRef(onPlanClick);
  const planFinishRef = useRef(onPlanFinish);
  const planCommitRef = useRef(onPlanCommit);
  const planSnapPointRef = useRef(planSnapPoint);
  const planVerticesRef = useRef(planVertices);
  const planWidthRef = useRef(planWidth);
  planDrawRef.current = planDraw;
  planMeasureRef.current = planMeasure;
  planEditRef.current = planEdit;
  planVertexModeRef.current = planVertexMode;
  planClickRef.current = onPlanClick;
  planFinishRef.current = onPlanFinish;
  planCommitRef.current = onPlanCommit;
  planSnapPointRef.current = planSnapPoint;
  planVerticesRef.current = planVertices;
  planWidthRef.current = planWidth;
  const editHitRef = useRef(onEditHit);
  editHitRef.current = onEditHit;
  const editPlaceRef = useRef(onEditPlace);
  editPlaceRef.current = onEditPlace;
  const anchorRef = useRef(null);
  const hiddenRef = useRef(hiddenLayerIds);
  hiddenRef.current = hiddenLayerIds;
  const routeRef = useRef(route);
  routeRef.current = route;
  const zoomedRoute = useRef("");
  anchorRef.current = placeAnchor;
  const eventsRef = useRef(events);
  eventsRef.current = events;
  const ref = useRef(null);
  const api = useRef(null);
  const hoverRef = useRef(onHoverMeasure);
  const leaveRef = useRef(onLeave);
  const focusRef = useRef(onFocusChange);
  const [ready, setReady] = useState(false);
  hoverRef.current = onHoverMeasure;
  leaveRef.current = onLeave;
  focusRef.current = onFocusChange;

  useEffect(() => {
    if (!signedIn) return undefined;
    let view;
    let cancelled = false;
    prepareRoads();
    let pendingFix;
    let takeFix = null;
    let fixesLeft = navigator.geolocation ? 2 : 0;
    const giveFix = (coords) => {
      if (cancelled) return;
      if (coords) {
        if (takeFix) takeFix(coords);
        else pendingFix = coords;
        return;
      }
      fixesLeft -= 1;
      if (pendingFix || fixesLeft > 0) return;
      if (takeFix) takeFix(null);
      else pendingFix = null;
    };
    if (navigator.geolocation) {
      navigator.geolocation.getCurrentPosition(
        (pos) => giveFix(pos.coords),
        () => giveFix(null),
        { enableHighAccuracy: false, maximumAge: 180000, timeout: 4000 },
      );
      navigator.geolocation.getCurrentPosition(
        (pos) => giveFix(pos.coords),
        () => giveFix(null),
        { enableHighAccuracy: true, maximumAge: 10000, timeout: 12000 },
      );
    }
    loadModules(MODULES).then(async (mods) => {
      if (cancelled || !ref.current) return;
      const [Map, MapView, FeatureLayer, GraphicsLayer, Graphic, Polyline, Point, Polygon, geometryEngine, SimpleLineSymbol, SimpleMarkerSymbol, SimpleFillSymbol, TextSymbol, FeatureEffect, FeatureFilter, Search, Locate, webMercatorUtils, esriConfig] = mods;
      refusePortalDialog();
      try {
        await signInToLrs();
      } catch (error) {
        console.warn("[LRS] Map token unavailable", error);
      }
      if (cancelled || !ref.current) return;
      if (GEOCODE_KEY) {
        esriConfig.request.interceptors.push({
          urls: /esrirw\.rw\/server\/rest\/services\/Reverse_Geocoding_Version9/i,
          before(params) {
            // Prefer Authorization-style query only when a key is configured via env.
            params.requestOptions.query = {
              ...params.requestOptions.query,
              token: GEOCODE_KEY,
            };
          },
        });
      } else {
        console.warn(
          "[LRS] VITE_GEOCODE_KEY is not set — place search / reverse geocode is disabled.",
        );
      }
      const overlay = new GraphicsLayer({ id: "lrs-overlay", listMode: "hide" });
      const cursorLayer = new GraphicsLayer({ id: "lrs-cursor", listMode: "hide" });
      const projectLayer = new GraphicsLayer({ id: "lrs-project", listMode: "hide" });
      const analysisLayer = new GraphicsLayer({ id: "lrs-analysis", listMode: "hide" });
      const segmentLayer = new GraphicsLayer({ id: "lrs-segment", listMode: "hide" });
      const hotspotLayer = new GraphicsLayer({ id: "lrs-hotspots", listMode: "hide" });
      const compareLayer = new GraphicsLayer({ id: "lrs-compare", listMode: "hide" });
      const compareCursorLayer = new GraphicsLayer({ id: "lrs-compare-cursor", listMode: "hide" });
      const hereLayer = new GraphicsLayer({ id: "lrs-here", listMode: "hide" });
      const accidentLayer = new GraphicsLayer({ id: "lrs-accidents", listMode: "hide" });
      const placeLayer = new GraphicsLayer({ id: "lrs-place", listMode: "hide" });
      const pmsLayer = new GraphicsLayer({ id: "lrs-pms", listMode: "hide", visible: false });
      const countryLayer = new GraphicsLayer({ id: "lrs-rwanda", listMode: "hide" });
      let pavementOn = false;
      let pavementPick = null;
      const map = new Map({ basemap: "satellite", layers: [countryLayer, analysisLayer, compareLayer, overlay, hotspotLayer, segmentLayer, projectLayer, accidentLayer, compareCursorLayer, cursorLayer, hereLayer, placeLayer, pmsLayer] });
      view = new MapView({
        container: ref.current,
        map,
        center: OPEN_AT.center,
        scale: OPEN_AT.scale,
        highlightOptions: { color: [232, 122, 46], haloOpacity: 0 },
      });
      view.ui.remove("attribution");
      const drawRwanda = () => {
        const params = new URLSearchParams({
          where: "1=1",
          outFields: "",
          returnGeometry: "true",
          outSR: "4326",
          maxAllowableOffset: "0.001",
          f: "json",
        });
        fetch(`${ADMIN}/2/query?${params}`).then((response) => response.json()).then((data) => {
          if (cancelled || data?.error) return;
          const polygons = (data.features || [])
            .map((feature) => feature.geometry?.rings)
            .filter((rings) => rings?.length)
            .map((rings) => new Polygon({ rings, spatialReference: { wkid: 4326 } }));
          if (!polygons.length) return;
          const united = polygons.length === 1 ? polygons[0] : geometryEngine.union(polygons);
          const parts = Array.isArray(united) ? united : [united];
          const symbol = new SimpleFillSymbol({
            color: [0, 0, 0, 0],
            outline: { color: [148, 163, 184, 0.95], width: 1 },
          });
          parts.forEach((part) => {
            if (!part?.rings?.length) return;
            countryLayer.add(new Graphic({ geometry: new Polygon(outerRing(part)), symbol }));
          });
          map.reorder(countryLayer, 0);
        }).catch((error) => console.warn("[LRS] Could not draw the Rwanda boundary", error));
      };
      drawRwanda();
      const search = new Search({
        view,
        includeDefaultSources: false,
        popupEnabled: false,
        resultGraphicEnabled: false,
        locationEnabled: false,
        sources: GEOCODE_KEY
          ? [{
              url: GEOCODE_URL,
              apiKey: GEOCODE_KEY,
              singleLineFieldName: "SingleLine",
              name: "Rwanda places",
              placeholder: "Search a place in Rwanda",
              suggestionsEnabled: true,
              minSuggestCharacters: 2,
              maxSuggestions: 6,
              maxResults: 6,
              outFields: ["LongLabel", "ShortLabel", "Match_addr", "PlaceName", "Addr_type"],
            }]
          : [],
      });
      search.on("select-result", (event) => {
        const geometry = event.result?.feature?.geometry;
        const point = geometry?.type === "point" ? geometry : geometry?.extent?.center;
        const attributes = event.result?.feature?.attributes || {};
        const name = attributes.LongLabel || attributes.ShortLabel || attributes.Match_addr || event.result?.name || "Search result";
        if (point) originRef.current?.([point.longitude, point.latitude], name);
      });
      const placeName = (longitude, latitude) => {
        if (!GEOCODE_KEY) return Promise.resolve("");
        // POST keeps the geocode key out of the query string / Referer.
        const body = new URLSearchParams({
          f: "json",
          location: `${longitude},${latitude}`,
          outSR: "4326",
          token: GEOCODE_KEY,
        });
        return fetch(`${GEOCODE_URL}/reverseGeocode`, {
          method: "POST",
          headers: { "Content-Type": "application/x-www-form-urlencoded" },
          body,
        })
          .then((response) => response.json())
          .then((data) => {
            const address = data.address || {};
            return address.LongLabel || address.ShortLabel || address.Match_addr || address.Address || "";
          })
          .catch(() => "");
      };
      const nameOrigin = (longitude, latitude, fallback, options) => {
        originRef.current?.([longitude, latitude], fallback, options);
        placeName(longitude, latitude).then((name) => {
          if (name) originRef.current?.([longitude, latitude], name, options);
        });
      };
      const hereMarks = [];
      const showHere = (longitude, latitude) => {
        if (hereMarks.length) view.graphics.removeMany(hereMarks);
        hereMarks.length = 0;
        const point = new Point({ longitude, latitude });
        const halo = new Graphic({
          geometry: point,
          attributes: { here: true },
          symbol: new SimpleMarkerSymbol({ style: "circle", color: [37, 99, 235, 0.3], size: 36, outline: { color: [255, 255, 255, 0.95], width: 2 } }),
        });
        const dot = new Graphic({
          geometry: point,
          attributes: { here: true },
          symbol: new SimpleMarkerSymbol({ style: "circle", color: [37, 99, 235, 1], size: 14, outline: { color: [255, 255, 255], width: 3 } }),
        });
        hereMarks.push(halo, dot);
        view.graphics.addMany(hereMarks);
        return point;
      };
      let locationPending = Boolean(navigator.geolocation);
      let drawNearbyRoads = () => {};
      const zoomToHere = (longitude, latitude) => {
        const point = showHere(longitude, latitude);
        const zoom = Math.min(view.constraints?.effectiveMaxZoom ?? HERE_ZOOM, HERE_ZOOM);
        drawNearbyRoads(longitude, latitude);
        view.goTo({ target: point, zoom }, { duration: 450 }).catch(() => {}).finally(() => {
          locationPending = false;
          if (!cancelled) refreshExtent();
        });
        nameOrigin(longitude, latitude, "My location", { wide: true });
        console.info(`[LRS] Current location ${latitude.toFixed(5)}, ${longitude.toFixed(5)}`);
      };
      const locateHost = document.createElement("div");
      const locate = new Locate({ view, container: locateHost, popupEnabled: false, scale: 1128 });
      locate.on("locate", (event) => {
        const coords = event.position?.coords;
        if (!coords) return;
        zoomToHere(coords.longitude, coords.latitude);
      });
      locate.on("locate-error", (event) => console.warn("[LRS] Could not get current location", event.error));
      const home = document.createElement("button");
      home.type = "button";
      home.className = "map-home esri-widget esri-widget--button";
      home.title = "Home";
      home.setAttribute("aria-label", "Return the map home");
      home.innerHTML = `<svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path fill="currentColor" d="M8 1.4 1.2 7.2h1.6V14h3.6V9.2h3.2V14h3.6V7.2h1.6L8 1.4Z"/></svg>`;
      home.addEventListener("click", () => {
        view.goTo({ center: OPEN_AT.center, scale: OPEN_AT.scale }, { duration: 700 }).catch(() => {});
      });
      const nav = document.createElement("div");
      nav.className = "map-nav";
      nav.append(locateHost);
      // Home sits directly under the zoom in / zoom out buttons.
      view.ui.add(home, { position: "top-left", index: 1 });
      view.ui.add(search, { position: "top-right", index: 0 });
      view.ui.add(nav, { position: "top-right", index: 1 });
      if (uiPanel) {
        uiPanel.className = "analysis-host";
        view.ui.add(uiPanel, { position: "top-right", index: 2 });
        view.watch("height", (height) => { uiPanel.style.maxHeight = `${Math.max(140, height - 120)}px`; });
        uiPanel.style.maxHeight = `${Math.max(140, (view.height || 500) - 120)}px`;
      }
      const lrsLayers = LRS_LAYER_DEFS.map(() => null);
      const roadIndex = LRS_LAYER_DEFS.findIndex((def) => def.route);
      const roadDef = LRS_LAYER_DEFS[roadIndex];
      const roadLayer = new GraphicsLayer({ id: `lrs-${roadDef.id}`, title: roadDef.title, listMode: "hide" });
      lrsLayers[roadIndex] = roadLayer;
      map.add(roadLayer, 0);
      const roadCasing = new SimpleLineSymbol({ color: [120, 128, 138, 0.95], width: 4.2, cap: "round", join: "round" });
      const roadCenter = new SimpleLineSymbol({ color: [255, 255, 255, 0.98], width: 1.8, cap: "round", join: "round" });
      const roadCasingEdit = new SimpleLineSymbol({ color: [146, 84, 24, 0.55], width: 5.5, cap: "round", join: "round" });
      const roadCenterEdit = new SimpleLineSymbol({ color: [255, 196, 92, 0.9], width: 2.6, cap: "round", join: "round" });
      const roadCasingOff = new SimpleLineSymbol({ color: [148, 163, 184, 0.05], width: 1.2, cap: "round", join: "round" });
      const roadCenterOff = new SimpleLineSymbol({ color: [255, 255, 255, 0.03], width: 0.5, cap: "round", join: "round" });
      const segmentCasing = new SimpleLineSymbol({ color: [255, 255, 255, 1], width: 8, cap: "round", join: "round" });
      const drawnRoads = new globalThis.Map();
      const roadLines = [];
      const accidentsSeen = new globalThis.Map();
      let accidentFeatures = [];
      const routeWhere = { value: null };
      const effectFor = () => (routeWhere.value
        ? new FeatureEffect({ filter: new FeatureFilter({ where: routeWhere.value }), excludedEffect: "opacity(16%) grayscale(60%)" })
        : null);
      const rendererFor = (def) => {
        const rule = VALUE_COLORS[def.id];
        if (!rule || def.kind !== "line") return { type: "simple", symbol: symbolFor(def) };
        const width = Math.max(def.width || 3, 5);
        // Carriageway lines: soft fill, same-hue casing, width by lane type.
        const line = (color, key) => (def.id === 3
          ? carriagewaySymbol(key, color, key ? undefined : width)
          : { type: "simple-line", color, width, cap: "round", join: "round" });
        return {
          type: "unique-value",
          field: "tone",
          defaultSymbol: line(def.color),
          uniqueValueInfos: [
            ...Object.entries(rule.colors).map(([value, color]) => ({ value: String(value), symbol: line(color, value) })),
            ...(def.id === PAVEMENT_LAYER_ID ? PAVED_TYPE_SHADES.map((shade) => ({ value: shade.key, symbol: line(shade.color) })) : []),
          ],
        };
      };
      const symbolFor = (def) => {
        if (def.kind === "point") {
          const icon = markerSymbol(def);
          if (icon) return icon;
          return def.shape === "x"
            ? { type: "simple-marker", style: "x", color: def.color, size: 8, outline: { color: def.color, width: 1.6 } }
            : { type: "simple-marker", style: def.shape || "circle", color: def.color, size: 8, outline: { color: [255, 255, 255, 0.9], width: 0.8 } };
        }
        if (def.id === 3) return carriagewaySymbol(null, def.color, def.width || 2.5);
        return { type: "simple-line", color: def.color, width: def.width || 2.5, cap: "round", join: "round" };
      };
      const nativeLine = (geometry) => {
        const rawX = geometry?.curvePaths?.[0]?.[0]?.[0] ?? geometry?.paths?.[0]?.[0]?.[0];
        if (!Number.isFinite(rawX)) return null;
        const spatialReference = Math.abs(rawX) > 180 ? { wkid: 102100 } : { wkid: 4326 };
        if (geometry.curvePaths?.length) return new Polyline({ curvePaths: geometry.curvePaths, spatialReference });
        if (geometry.paths?.length) return new Polyline({ paths: geometry.paths, spatialReference });
        return null;
      };
      const lineOnRoute = (from, to) => {
        const active = routeRef.current;
        if (!active?.vertices?.length) return null;
        if (!Number.isFinite(from) || !Number.isFinite(to) || Math.abs(to - from) < 0.02) return null;
        const length = active.lengthKm || active.measures?.[active.measures.length - 1] || 0;
        let start = Math.min(from, to);
        let end = Math.max(from, to);
        if (length > 0 && end > length * 3 && end > 50) return null;
        if (length > 0) {
          start = Math.max(0, Math.min(length, start));
          end = Math.max(start, Math.min(length, end));
        }
        const slice = sliceVertices(active.vertices, active.measures, start, end);
        return slice.length > 1 ? new Polyline({ paths: [slice], spatialReference: { wkid: 4326 } }) : null;
      };
      const pause = () => new Promise((resolve) => setTimeout(resolve, 0));
      const seen = LRS_LAYER_DEFS.map(() => new globalThis.Map());
      const covered = LRS_LAYER_DEFS.map(() => []);
      const chains = LRS_LAYER_DEFS.map(() => Promise.resolve());
      const covers = (index, box, faithful) => covered[index].some((item) => (
        item.xmin <= box.xmin && item.ymin <= box.ymin && item.xmax >= box.xmax && item.ymax >= box.ymax
        && (!faithful || item.faithful)
      ));
      const geographicExtent = () => {
        const extent = view.extent;
        if (!extent) return null;
        const geo = extent.spatialReference?.isGeographic ? extent : webMercatorUtils.webMercatorToGeographic(extent);
        if (!geo || !Number.isFinite(geo.xmin)) return null;
        return { xmin: geo.xmin, ymin: geo.ymin, xmax: geo.xmax, ymax: geo.ymax };
      };
      const roadShape = (geometry) => {
        if (geometry?.curvePaths?.length) return new Polyline({ curvePaths: geometry.curvePaths, spatialReference: { wkid: 4326 } });
        if (geometry?.paths?.length) return new Polyline({ paths: geometry.paths, spatialReference: { wkid: 4326 } });
        return null;
      };
      const roadDetail = (geometry) => (geometry?.curvePaths?.length ? 100000 : (geometry?.paths || []).reduce((sum, path) => sum + path.length, 0));
      const syncRoadLines = () => {
        roadLines.length = 0;
        drawnRoads.forEach((entry) => {
          flattenPaths(entry.geometry).forEach((vertices) => {
            if (vertices.length < 2) return;
            const measures = [0];
            for (let i = 1; i < vertices.length; i += 1) measures.push(measures[i - 1] + haversineKm(vertices[i - 1], vertices[i]));
            if (measures[measures.length - 1] < 0.05) return;
            let minX = Infinity;
            let minY = Infinity;
            let maxX = -Infinity;
            let maxY = -Infinity;
            vertices.forEach(([x, y]) => {
              if (x < minX) minX = x;
              if (y < minY) minY = y;
              if (x > maxX) maxX = x;
              if (y > maxY) maxY = y;
            });
            roadLines.push({ vertices, measures, minX, minY, maxX, maxY, rid: entry.casing?.attributes?.rid || "", route: entry.casing?.attributes?.route || "" });
          });
        });
      };
      const drawSpan = (vertices, measures, span) => {
        const slice = sliceVertices(vertices, measures, span.from, span.to);
        if (slice.length < 2) return;
        const geometry = new Polyline({ paths: [slice], spatialReference: { wkid: 4326 } });
        hotspotLayer.add(new Graphic({ geometry, symbol: segmentCasing }));
        hotspotLayer.add(new Graphic({
          geometry,
          symbol: new SimpleLineSymbol({ color: span.ink, width: 4.5, cap: "round", join: "round" }),
        }));
      };
      let hiddenAccidentKey = "";
      /** Accidents inside a red/yellow 1 km section are drawn by the section, not as points. */
      const hideAccidentPoints = (oids) => {
        const index = LRS_LAYER_DEFS.findIndex((def) => def.id === ACCIDENT_LAYER);
        const layer = index >= 0 ? lrsLayers[index] : null;
        const list = [...oids].filter((oid) => Number.isFinite(oid)).sort((a, b) => a - b);
        hiddenAccidentKey = list.join(",");
        if (!layer || layer === "pending") return;
        const where = hiddenAccidentKey ? `oid NOT IN (${hiddenAccidentKey})` : null;
        if ((layer.definitionExpression || null) !== where) layer.definitionExpression = where;
      };
      const paintHotspots = () => {
        hotspotLayer.removeAll();
        if ((hiddenRef.current || []).includes(ACCIDENT_LAYER)) {
          hideAccidentPoints([]);
          return;
        }
        const hiddenOids = new Set();
        const box = geographicExtent();
        const nearby = box && Math.abs(box.xmax - box.xmin) <= 0.6 && roadLines.length;
        const activeKey = routeRef.current?.id ? routeKey(routeRef.current.id) : "";
        const located = roadLines.map(() => []);
        if (nearby) accidentFeatures.forEach((feature) => {
          if (!accidentInLastMonth(accidentTime(feature.attributes))) return;
          if (feature.geometry?.x === undefined) return;
          const at = toLonLat(feature.geometry.x, feature.geometry.y);
          if (!at) return;
          let best = null;
          roadLines.forEach((line, index) => {
            if (activeKey && line.route === activeKey) return;
            if (at[0] < line.minX - 0.002 || at[0] > line.maxX + 0.002 || at[1] < line.minY - 0.002 || at[1] > line.maxY + 0.002) return;
            const hit = locateOnRoute(line.vertices, line.measures, at, 0.12);
            if (!hit || (best && hit.distanceKm >= best.distanceKm)) return;
            best = { index, measure: hit.measure, distanceKm: hit.distanceKm };
          });
          const oid = Number(feature.attributes?.OBJECTID ?? feature.attributes?.objectid);
          if (best) located[best.index].push({ measure: best.measure, oid });
        });
        located.forEach((hits, index) => {
          const line = roadLines[index];
          const lengthKm = line.measures[line.measures.length - 1];
          const spans = hotspotSpans(hits.map((hit) => hit.measure), lengthKm);
          spans.forEach((span) => drawSpan(line.vertices, line.measures, span));
          hits.forEach((hit) => {
            if (inHotspot(spans, hit.measure, lengthKm)) hiddenOids.add(hit.oid);
          });
        });
        const active = routeRef.current;
        if (active?.vertices?.length) {
          const { spans, hiddenIds } = routeHotspots(eventsRef.current, active.lengthKm);
          spans.forEach((span) => drawSpan(active.vertices, active.measures, span));
          (eventsRef.current || []).forEach((item) => {
            if (hiddenIds.has(item.id)) hiddenOids.add(Number(item.oid));
          });
        }
        hideAccidentPoints(hiddenOids);
      };
      const accidentBoxes = [];
      const boxHolds = (item, extent) => item.xmin <= extent.xmin && item.ymin <= extent.ymin && item.xmax >= extent.xmax && item.ymax >= extent.ymax;
      const rememberAccidents = (features) => {
        (features || []).forEach((feature) => {
          const oid = feature.attributes?.OBJECTID ?? feature.attributes?.objectid;
          if (oid !== undefined && oid !== null) accidentsSeen.set(oid, feature);
        });
        accidentFeatures = [...accidentsSeen.values()];
        paintHotspots();
      };
      const ensureAccidents = (extent) => {
        if (!extent) return Promise.resolve();
        if (accidentBoxes.some((item) => boxHolds(item, extent))) {
          paintHotspots();
          return Promise.resolve();
        }
        const def = LRS_LAYER_DEFS.find((item) => item.id === ACCIDENT_LAYER);
        if (!def) return Promise.resolve();
        accidentBoxes.push(extent);
        return loadLayerInExtent(def, extent).then((result) => {
          if (!cancelled) rememberAccidents(result.features);
        }).catch((error) => {
          const at = accidentBoxes.indexOf(extent);
          if (at >= 0) accidentBoxes.splice(at, 1);
          console.warn("[LRS] Accident segments failed", error);
        });
      };
      const paintRoads = (features, routeFieldName) => {
        const fresh = [];
        features.forEach((feature) => {
          const oid = Number(feature.attributes?.OBJECTID ?? feature.attributes?.objectid);
          const shape = feature.geometry ? roadShape(feature.geometry) : null;
          if (!oid || !shape) return;
          const detail = roadDetail(feature.geometry);
          const previous = drawnRoads.get(oid);
          if (previous && (previous.detail || 0) >= detail) return;
          if (previous) roadLayer.removeMany([previous.casing, previous.center]);
          const rid = routeFieldName ? String(feature.attributes?.[routeFieldName] ?? "").trim() : "";
          const attributes = { oid, detail, rid, route: rid ? routeKey(rid) : "" };
          const casing = new Graphic({ geometry: shape, symbol: roadCasing, attributes: { ...attributes, part: "casing" } });
          const center = new Graphic({ geometry: shape, symbol: roadCenter, attributes: { ...attributes, part: "center" } });
          drawnRoads.set(oid, { casing, center, detail, geometry: feature.geometry });
          fresh.push(casing, center);
        });
        if (fresh.length) {
          roadLayer.addMany(fresh);
          console.info(`[LRS] Roads drawn: ${fresh.length} (${drawnRoads.size} on the map)`);
        }
        syncRoadLines();
        paintHotspots();
      };
      drawNearbyRoads = (longitude, latitude) => {
        if ((hiddenRef.current || []).includes(roadDef.id)) return;
        const km = 1.2;
        const dLat = km / 111;
        const dLon = km / (111 * Math.max(0.2, Math.cos((latitude * Math.PI) / 180)));
        const box = { xmin: longitude - dLon, ymin: latitude - dLat, xmax: longitude + dLon, ymax: latitude + dLat };
        if (covers(roadIndex, box, true)) return;
        const record = { ...box, faithful: true };
        covered[roadIndex].push(record);
        const started = performance.now();
        ensureAccidents(box);
        loadRoadsInExtent(box).then((result) => {
          if (cancelled) return;
          paintRoads(result.features, result.routeField);
          console.info(`[LRS] Nearby roads in ${Math.round(performance.now() - started)} ms`);
        }).catch((error) => {
          const at = covered[roadIndex].indexOf(record);
          if (at >= 0) covered[roadIndex].splice(at, 1);
          console.warn("[LRS] Nearby roads failed", error);
        });
      };
      const ensureLayer = (def) => {
        const index = LRS_LAYER_DEFS.findIndex((item) => item.id === def.id);
        if (lrsLayers[index] && lrsLayers[index] !== "pending") return lrsLayers[index];
        const featureLayer = new FeatureLayer({
          id: `lrs-${def.id}`,
          title: def.title,
          source: [],
          objectIdField: "oid",
          fields: [
            { name: "oid", type: "oid" },
            { name: "route", type: "string" },
            { name: "rid", type: "string" },
            { name: "tone", type: "string" },
            { name: "fromM", type: "double" },
            { name: "toM", type: "double" },
          ],
          geometryType: def.kind === "point" ? "point" : "polyline",
          spatialReference: { wkid: 4326 },
          renderer: rendererFor(def),
          outFields: ["route", "rid", "tone"],
          popupEnabled: false,
          listMode: "hide",
          visible: !(hiddenRef.current || []).includes(def.id),
          featureEffect: def.showAll ? null : effectFor(),
          definitionExpression: def.id === ACCIDENT_LAYER && hiddenAccidentKey ? `oid NOT IN (${hiddenAccidentKey})` : null,
        });
        lrsLayers[index] = featureLayer;
        const aboveRoute = map.layers.indexOf(overlay) + 1;
        const aboveLines = map.layers.indexOf(placeLayer);
        map.add(featureLayer, def.kind === "point" ? Math.max(aboveLines, aboveRoute) : aboveRoute);
        return featureLayer;
      };
      const graphicsFor = (features, routeField, index, keepCurves) => {
        const add = [];
        const update = [];
        features.forEach((feature) => {
          const oid = Number(feature.attributes?.OBJECTID ?? feature.attributes?.objectid);
          if (!oid) return;
          const g = feature.geometry;
          if (!g) return;
          const def = LRS_LAYER_DEFS[index];
          const fromM = Number(feature.attributes?.frommeasure);
          const toM = Number(feature.attributes?.tomeasure);
          let geometry = null;
          let detail = 1;
          if (g.x !== undefined) {
            const at = toLonLat(g.x, g.y);
            if (at) geometry = new Point({ longitude: at[0], latitude: at[1] });
          } else if (def.kind === "point") {
            const rid = routeField ? String(feature.attributes?.[routeField] ?? "").trim() : "";
            const active = routeRef.current;
            const onRoute = Boolean(active && rid && routeKey(rid) === routeKey(active.id));
            const measure = Number.isFinite(fromM) && Number.isFinite(toM) ? (fromM + toM) / 2 : fromM;
            const snapped = onRoute && Number.isFinite(measure) ? pointAtMeasure(active.vertices, active.measures, measure) : null;
            if (snapped) geometry = new Point({ longitude: snapped[0], latitude: snapped[1] });
            else {
              const path = flattenPaths(g)[0];
              const mid = path?.[Math.floor((path.length - 1) / 2)];
              const at = mid ? toLonLat(mid[0], mid[1]) : null;
              if (at) geometry = new Point({ longitude: at[0], latitude: at[1] });
            }
          } else {
            const rid = routeField ? String(feature.attributes?.[routeField] ?? "").trim() : "";
            const active = routeRef.current;
            const onRoute = Boolean(active && rid && routeKey(rid) === routeKey(active.id));
            geometry = (onRoute ? lineOnRoute(fromM, toM) : null) || nativeLine(g);
            if (!geometry && keepCurves) {
              const paths = flattenPaths(g).filter((path) => path.length > 1);
              if (paths.length) geometry = new Polyline({ paths, spatialReference: { wkid: 4326 } });
            }
            detail = g.curvePaths?.length ? 100000 : 8000;
          }
          if (!geometry) return;
          const previous = seen[index].get(oid);
          if (previous !== undefined && previous >= detail) return;
          seen[index].set(oid, detail);
          const rid = routeField ? String(feature.attributes?.[routeField] ?? "").trim() : "";
          const graphic = new Graphic({
            geometry,
            attributes: {
              oid,
              route: rid ? routeKey(rid) : "",
              rid,
              tone: lineTone(def.id, feature.attributes),
              fromM: Number.isFinite(fromM) ? fromM : null,
              toM: Number.isFinite(toM) ? toM : null,
            },
          });
          if (previous === undefined) add.push(graphic);
          else update.push(graphic);
        });
        return { add, update };
      };
      const addFeatures = (def, features, routeField) => {
        const index = LRS_LAYER_DEFS.findIndex((item) => item.id === def.id);
        if (index < 0 || !features?.length) return Promise.resolve();
        chains[index] = chains[index].then(async () => {
          if (cancelled) return;
          const layer = ensureLayer(def);
          if (!layer.loaded) await layer.load();
          const { add, update } = graphicsFor(features, routeField, index, Boolean(def.route));
          for (let i = 0; i < add.length; i += 40) {
            if (cancelled) return;
            await layer.applyEdits({ addFeatures: add.slice(i, i + 40) });
            await pause();
          }
          for (let i = 0; i < update.length; i += 40) {
            if (cancelled) return;
            await layer.applyEdits({ updateFeatures: update.slice(i, i + 40) });
            await pause();
          }
          if (add.length || update.length) console.info(`[LRS] ${def.title}: added ${add.length}, updated ${update.length} (${seen[index].size} total)`);
          raiseEditLayers();
          if (!def.route) alignLines();
        }).catch((error) => console.warn(`[LRS] Could not draw ${def.title}`, error));
        return chains[index];
      };
      const alignLines = () => {
        const active = routeRef.current;
        if (!active?.vertices?.length) return;
        const key = routeKey(active.id);
        lrsLayers.forEach((layer, index) => {
          const def = LRS_LAYER_DEFS[index];
          if (!layer || layer === "pending" || !def || def.route || !layer.queryFeatures) return;
          if (def.kind !== "line" && def.kind !== "point") return;
          layer.queryFeatures().then((result) => {
            if (cancelled || routeKey(routeRef.current?.id) !== key) return;
            const updates = [];
            (result.features || []).forEach((graphic) => {
              if (graphic.attributes?.route !== key) return;
              const from = Number(graphic.attributes?.fromM);
              const to = Number(graphic.attributes?.toM);
              if (def.kind === "point") {
                if (!Number.isFinite(from) || !Number.isFinite(to) || Math.abs(to - from) < 0.02) return;
                const at = pointAtMeasure(active.vertices, active.measures, (from + to) / 2);
                if (!at) return;
                graphic.geometry = new Point({ longitude: at[0], latitude: at[1] });
              } else {
                const geometry = lineOnRoute(from, to);
                if (!geometry) return;
                graphic.geometry = geometry;
              }
              updates.push(graphic);
            });
            if (updates.length) layer.applyEdits({ updateFeatures: updates }).catch(() => {});
          }).catch(() => {});
        });
      };
      const refreshExtent = () => {
        const box = geographicExtent();
        if (!box) return Promise.resolve();
        const hidden = new Set(hiddenRef.current || []);
        const faithful = Math.abs(box.xmax - box.xmin) < 0.05;
        const jobs = [];
        LRS_LAYER_DEFS.forEach((def, index) => {
          if (!def.route && editingRef.current) return;
          if (def.route) {
            if (hidden.has(def.id) || covers(index, box, faithful)) return;
            const record = { ...box, faithful };
            covered[index].push(record);
            jobs.push(ensureAccidents(box));
            jobs.push(loadRoadsInExtent(box).then((result) => {
              if (!cancelled) paintRoads(result.features, result.routeField);
            }).catch((error) => {
              const at = covered[index].indexOf(record);
              if (at >= 0) covered[index].splice(at, 1);
              console.warn("[LRS] Road Network view query failed", error);
            }));
            return;
          }
          const detailed = def.kind !== "point" && faithful;
          if (hidden.has(def.id) || covers(index, box, detailed)) return;
          const record = { ...box, faithful: detailed };
          covered[index].push(record);
          const load = loadLayerInExtent(def, box);
          jobs.push(load.then((result) => {
            if (cancelled) return null;
            if (def.id === ACCIDENT_LAYER) rememberAccidents(result.features);
            return addFeatures(def, result.features, result.routeField);
          }).catch((error) => {
            const boxes = covered[index];
            const at = boxes.indexOf(record);
            if (at >= 0) boxes.splice(at, 1);
            console.warn(`[LRS] ${def.title} view query failed`, error);
          }));
        });
        return Promise.all(jobs);
      };
      view.watch("stationary", (isStationary) => {
        if (isStationary && !locationPending) refreshExtent();
      });
      const whenReady = (tries = 0) => {
        if (cancelled || tries > 40) return;
        if (!geographicExtent()) {
          setTimeout(() => whenReady(tries + 1), 150);
          return;
        }
        refreshExtent();
      };
      let placed = false;
      let placedAt = null;
      takeFix = (coords) => {
        if (cancelled) return;
        if (!coords) {
          if (!placed) {
            locationPending = false;
            whenReady();
          }
          return;
        }
        const shifted = placedAt && Math.hypot(coords.longitude - placedAt[0], coords.latitude - placedAt[1]) > 0.004;
        placedAt = [coords.longitude, coords.latitude];
        if (!placed || shifted) {
          placed = true;
          zoomToHere(coords.longitude, coords.latitude);
          return;
        }
        showHere(coords.longitude, coords.latitude);
        drawNearbyRoads(coords.longitude, coords.latitude);
      };
      if (!navigator.geolocation) takeFix(null);
      else if (pendingFix !== undefined) takeFix(pendingFix);
      const clearPlacePreview = () => {
        const stale = placeLayer.graphics.filter((graphic) => graphic.attributes?.preview).toArray();
        if (stale.length) placeLayer.removeMany(stale);
      };
      const paintPlacePreview = () => {
        clearPlacePreview();
      };
      let hoverFrame = 0;
      let paintPlanPreview = () => {};
      let paintMeasureHover = () => {};
      view.on("pointer-move", (event) => {
        if (hoverFrame) return;
        hoverFrame = requestAnimationFrame(() => {
          hoverFrame = 0;
          const mapPoint = view.toMap(event);
          if (!mapPoint) return;
          if (api.current?.route) hoverRef.current?.(mapPoint.longitude, mapPoint.latitude);
          paintPlacePreview(mapPoint.longitude, mapPoint.latitude);
          paintPlanPreview(mapPoint.longitude, mapPoint.latitude);
          paintMeasureHover(mapPoint.longitude, mapPoint.latitude);
        });
      });
      view.on("pointer-leave", () => {
        leaveRef.current?.();
        clearPlacePreview();
      });
      const nearestRoadId = (longitude, latitude) => {
        let best = null;
        roadLines.forEach((line) => {
          if (!line.rid) return;
          const pad = 0.004;
          if (longitude < line.minX - pad || longitude > line.maxX + pad || latitude < line.minY - pad || latitude > line.maxY + pad) return;
          const hit = locateOnRoute(line.vertices, line.measures, [longitude, latitude], 0.18);
          if (!hit || (best && hit.distanceKm >= best.distanceKm)) return;
          best = { id: line.rid, distanceKm: hit.distanceKm };
        });
        return best?.id || "";
      };
      let dragIndex = -1;
      let dragVertices = null;
      let dragStartVertices = null;
      let dragOrigin = null;
      let suppressPlanClick = false;
      const vertexAt = (event) => {
        const vertices = dragVertices || planVerticesRef.current || [];
        let best = -1;
        let bestPx = 16;
        vertices.forEach((vertex, index) => {
          const screen = view.toScreen(new Point({ longitude: vertex[0], latitude: vertex[1] }));
          if (!screen) return;
          const distance = Math.hypot(screen.x - event.x, screen.y - event.y);
          if (distance < bestPx) {
            best = index;
            bestPx = distance;
          }
        });
        return best;
      };
      view.on("pointer-down", (event) => {
        if (!planEditRef.current || planDrawRef.current) return;
        const mode = planVertexModeRef.current || "move";
        if (mode !== "move" && mode !== "shift") return;
        const index = vertexAt(event);
        if (index < 0) return;
        event.stopPropagation();
        dragIndex = index;
        dragStartVertices = (planVerticesRef.current || []).map((vertex) => [...vertex]);
        dragVertices = dragStartVertices.map((vertex) => [...vertex]);
        dragOrigin = [event.mapPoint.longitude, event.mapPoint.latitude];
        suppressPlanClick = true;
      });
      view.on("pointer-up", () => {
        if (dragIndex < 0 || !dragVertices) return;
        const next = dragVertices.map((vertex) => [...vertex]);
        dragIndex = -1;
        dragVertices = null;
        dragStartVertices = null;
        dragOrigin = null;
        planCommitRef.current?.(next);
      });
      view.on("double-click", (event) => {
        if (!planDrawRef.current) return;
        event.stopPropagation();
        planFinishRef.current?.(event.mapPoint.longitude, event.mapPoint.latitude);
      });
      let measurePoints = [];
      let paintMeasure = () => {};
      /** First parcel among hit-test results: its reserve-table key and shape. */
      const parcelHitOf = (results, cadastre) => {
        for (const result of results || []) {
          const attr = result.graphic?.attributes || {};
          let key = "";
          if (attr.parcelKey) key = attr.parcelKey;
          else if (typeof attr.focusParcel === "string") key = attr.focusParcel;
          else if (cadastre && result.graphic?.layer === cadastre && (attr.OBJECTID || attr.upi))
            key = `${attr.district || "parcel"}-${attr.OBJECTID || attr.upi}`;
          if (key) return { key, geometry: result.graphic.geometry };
        }
        return null;
      };
      /** A parcel clicked on the map: outline it and select its table row. */
      const pickParcel = (hit) => {
        if (hit.geometry?.type === "polygon") markPlanParcel(hit.geometry, hit.key);
        parcelPickRef.current?.(hit.key);
      };
      view.on("click", (event) => {
        if (planMeasureRef.current) {
          event.stopPropagation();
          const point = [event.mapPoint.longitude, event.mapPoint.latitude];
          measurePoints = measurePoints.length >= 2 ? [point] : [...measurePoints, point];
          paintMeasure(measurePoints);
          return;
        }
        if (pavementOn) {
          event.stopPropagation();
          view.hitTest(event, { include: [pmsLayer] }).then((response) => {
            const hit = response.results.find((result) => result.graphic?.attributes?.pid != null);
            if (hit) pavementPick?.(hit.graphic.attributes.pid);
          }).catch(() => {});
          return;
        }
        if (planDrawRef.current || planEditRef.current) {
          event.stopPropagation();
          if (suppressPlanClick) {
            suppressPlanClick = false;
            return;
          }
          const longitude = event.mapPoint.longitude;
          const latitude = event.mapPoint.latitude;
          if (planDrawRef.current) {
            planClickRef.current?.(longitude, latitude);
            return;
          }
          const insertVertex = () => {
            if ((planVertexModeRef.current || "move") !== "move") return;
            const next = insertOnPath(planVerticesRef.current, [longitude, latitude]);
            if (next) planCommitRef.current?.(next);
          };
          // While a scenario is open for editing, a click on a parcel (not on the
          // alignment line itself) selects that parcel in the table below.
          const planGraphics = map.findLayerById("lrs-plan");
          const cadastre = map.findLayerById("lrs-parcels");
          const parcelLayers = [planGraphics, cadastre].filter((layer) => layer?.visible && layer.graphics.length);
          if (!parcelPickRef.current || !parcelLayers.length) {
            insertVertex();
            return;
          }
          view.hitTest(event, { include: parcelLayers }).then((response) => {
            const onLine = response.results.some((result) => {
              const graphic = result.graphic;
              return graphic?.layer === planGraphics &&
                (graphic.geometry?.type === "polyline" || graphic.attributes?.planVertex != null);
            });
            const hit = onLine ? null : parcelHitOf(response.results, cadastre);
            if (hit) pickParcel(hit);
            else insertVertex();
          }).catch(insertVertex);
          return;
        }
        // Allow a new map pick to replace a route that is still loading.
        if (busyRef.current?.current && (placingRef.current || editingRef.current))
          return;
        if (placingRef.current || editingRef.current) {
          const longitude = event.mapPoint.longitude;
          const latitude = event.mapPoint.latitude;
          const candidates = lrsLayers.filter((layer) => layer && layer !== "pending" && layer.visible);
          const finish = (explicitId, featureHit) => {
            // While adding, a click on an existing line is a start/end, not an edit.
            if (featureHit && !placingRef.current) {
              editHitRef.current?.(featureHit.layerId, featureHit.oid);
              return;
            }
            const routeId = explicitId || nearestRoadId(longitude, latitude);
            const active = routeRef.current;
            const same = Boolean(active?.vertices?.length && routeId && routeKey(active.id) === routeKey(routeId));
            if (routeId && !same) {
              if (editingRef.current && active?.vertices?.length) {
                if (placingRef.current) editPlaceRef.current?.(longitude, latitude);
                return;
              }
              clearPlacePreview();
              pickRef.current?.(routeId);
              return;
            }
            if (placingRef.current) editPlaceRef.current?.(longitude, latitude);
          };
          if (!candidates.length) {
            finish("", null);
            return;
          }
          view.hitTest(event, { include: candidates }).then((response) => {
            const assetHit = (kind) => response.results.find((result) => {
              const id = Number(String(result.graphic?.layer?.id || "").replace(/^lrs-/, ""));
              const def = LRS_LAYER_DEFS.find((item) => item.id === id);
              return def && !def.route && !def.readOnly && def.kind === kind && result.graphic?.attributes?.oid != null;
            });
            const picked = assetHit("point") || assetHit("line");
            const roadHit = response.results.find((result) => result.graphic?.attributes?.rid);
            const explicitId = String(roadHit?.graphic?.attributes?.rid ?? "").trim();
            const pickedId = picked ? Number(String(picked.graphic.layer?.id || "").replace(/^lrs-/, "")) : null;
            const pickedKind = LRS_LAYER_DEFS.find((item) => item.id === pickedId)?.kind;
            finish(explicitId, picked ? {
              layerId: pickedId,
              oid: picked.graphic.attributes.oid,
              kind: pickedKind,
            } : null);
          }).catch(() => finish("", null));
          return;
        }
        // Off the active route, a segment-mode click picks another road instead.
        if (
          segmentPickRef.current &&
          segmentClickRef.current?.(event.mapPoint.longitude, event.mapPoint.latitude) !== false
        ) {
          return;
        }
        if (pickingRef.current) {
          nameOrigin(event.mapPoint.longitude, event.mapPoint.latitude, "Picked on map");
          return;
        }
        const clickRoad = () => {
          const roadLayer = lrsLayers[roadIndex];
          if (!roadLayer || roadLayer === "pending" || !roadLayer.visible) return;
          const longitude = event.mapPoint?.longitude;
          const latitude = event.mapPoint?.latitude;
          const pick = (id) => {
            const routeId = String(id || "").trim();
            if (!routeId) return;
            console.info(`[LRS] Picked route ${routeId} from the map.`);
            // Instant network highlight before async route geometry loads.
            applyRouteEffect({ id: routeId }, null);
            pickRef.current?.(routeId);
          };
          const parcels = map.findLayerById("lrs-parcels");
          const include = parcels?.visible && parcels.graphics.length ? [roadLayer, parcels] : [roadLayer];
          view
            .hitTest(event, { include })
            .then((response) => {
              const hit = response.results.find(
                (result) => result.graphic?.layer === roadLayer,
              );
              const id = String(hit?.graphic?.attributes?.rid ?? "").trim();
              if (id) {
                pick(id);
                return;
              }
              // A parcel click opens its details; it should not snap to a nearby road.
              if (response.results.some((result) => result.graphic?.layer === parcels)) return;
              // Thin centreline is easy to miss — snap to nearest painted road.
              if (Number.isFinite(longitude) && Number.isFinite(latitude)) {
                pick(nearestRoadId(longitude, latitude));
              }
            })
            .catch(() => {
              if (Number.isFinite(longitude) && Number.isFinite(latitude)) {
                pick(nearestRoadId(longitude, latitude));
              }
            });
        };
        // A click on a reserve parcel highlights its row in the parcel table
        // (and does not pick the nearest road).
        const planGraphics = map.findLayerById("lrs-plan");
        const cadastre = map.findLayerById("lrs-parcels");
        const parcelLayers = [planGraphics, cadastre].filter((layer) => layer?.visible && layer.graphics.length);
        if (!parcelPickRef.current || !parcelLayers.length) {
          clickRoad();
          return;
        }
        view.hitTest(event, { include: parcelLayers }).then((response) => {
          const hit = parcelHitOf(response.results, cadastre);
          if (hit) pickParcel(hit);
          else clickRoad();
        }).catch(() => clickRoad());
      });
      const layerViews = new window.Map();
      const applyRouteEffect = (activeRoute, otherRoute) => {
        const ids = [activeRoute?.id, otherRoute?.id].filter(Boolean);
        const keyed = ids.map((id) => `'${routeKey(id).replace(/'/g, "''")}'`);
        const keys = new Set(ids.map((id) => routeKey(id)));
        routeWhere.value = keyed.length ? `route IN (${keyed.join(",")})` : null;
        roadLayer.graphics.forEach((graphic) => {
          const on = !keys.size || keys.has(graphic.attributes?.route);
          const center = graphic.attributes?.part === "center";
          const quiet = editingRef.current && on;
          const faded = Boolean(keys.size) && !on;
          graphic.symbol = center
            ? (on ? (quiet ? roadCenterEdit : roadCenter) : (faded ? roadCenterOff : roadCenter))
            : (on ? (quiet ? roadCasingEdit : roadCasing) : (faded ? roadCasingOff : roadCasing));
        });
        lrsLayers.forEach((layer, index) => {
          if (!layer || layer === "pending" || LRS_LAYER_DEFS[index].route) return;
          const lockRoute = editingRef.current;
          if (LRS_LAYER_DEFS[index].showAll && !lockRoute) {
            layer.featureEffect = null;
            return;
          }
          const lineEvent = LRS_LAYER_DEFS[index].kind === "line";
          layer.featureEffect = routeWhere.value
            ? new FeatureEffect({
              filter: new FeatureFilter({ where: routeWhere.value }),
              excludedEffect: lockRoute || lineEvent ? "opacity(0%)" : "opacity(16%) grayscale(60%)",
            })
            : null;
        });
      };
      const reloadLayer = (layerId) => {
        const index = LRS_LAYER_DEFS.findIndex((def) => def.id === layerId);
        if (index < 0) return;
        covered[index].length = 0;
        refreshExtent();
      };
      const raiseEditLayers = () => {
        const aboveRoute = map.layers.indexOf(overlay) + 1;
        lrsLayers.forEach((layer, index) => {
          const def = LRS_LAYER_DEFS[index];
          if (!layer || layer === "pending" || !def || def.route || def.kind !== "line") return;
          map.reorder(layer, aboveRoute);
        });
        const aboveLines = map.layers.indexOf(placeLayer);
        lrsLayers.forEach((layer, index) => {
          const def = LRS_LAYER_DEFS[index];
          if (!layer || layer === "pending" || !def || def.route || def.kind === "line") return;
          const base = symbolFor(def);
          const symbol = editingRef.current
            ? (base.type === "picture-marker"
              ? markerSymbol(def, 30)
              : { ...base, size: (base.size || 8) + 4, outline: { color: [255, 255, 255, 1], width: 1.5 } })
            : base;
          layer.renderer = { type: "simple", symbol };
          map.reorder(layer, aboveLines < 0 ? map.layers.length - 1 : aboveLines);
        });
      };
      const drawFeatures = (def, features) => {
        const id = routeRef.current?.id || "";
        const stamped = (features || []).map((feature) => ({
          ...feature,
          attributes: { ...(feature.attributes || {}), __route: id },
        }));
        return addFeatures(def, stamped, "__route").then(() => raiseEditLayers());
      };
      const showRouteLayer = (def, features, onlyRoute = false) => {
        const index = LRS_LAYER_DEFS.findIndex((item) => item.id === def.id);
        if (index < 0) return Promise.resolve();
        const layer = ensureLayer(def);
        chains[index] = chains[index].then(async () => {
          if (cancelled || !layer) return;
          if (!layer.loaded) await layer.load();
          const key = routeKey(routeRef.current?.id || "");
          const result = await layer.queryFeatures();
          const drop = onlyRoute
            ? (result.features || [])
            : (result.features || []).filter((feature) => {
              const value = feature.attributes?.route;
              return !key || value === key || !value;
            });
          if (onlyRoute) seen[index].clear();
          else drop.forEach((feature) => seen[index].delete(Number(feature.attributes?.oid)));
          if (drop.length) await layer.applyEdits({ deleteFeatures: drop });
        }).catch((error) => console.warn(`[LRS] Could not refresh ${def.title}`, error));
        return chains[index].then(() => drawFeatures(def, features || []));
      };
      const parcelLayer = new GraphicsLayer({ id: "lrs-parcels", listMode: "hide" });
      map.add(parcelLayer, map.layers.indexOf(roadLayer) + 1);
      const parcelSymbol = new SimpleFillSymbol({
        color: [0, 0, 0, 0],
        outline: { color: [180, 83, 9, 0.85], width: 1.1 },
      });
      const PARCEL_FIELDS = [
        ["upi", "UPI"],
        ["parcel_number", "Parcel number"],
        ["size", "Size"],
        ["province", "Province"],
        ["district", "District"],
        ["sector", "Sector"],
        ["cell", "Cell"],
        ["village", "Village"],
      ];
      const fmtNum = (value, digits = 2) =>
        Number(value).toLocaleString("en-US", {
          maximumFractionDigits: digits,
          minimumFractionDigits: 0,
        });
      /** Report buildings that sit on this parcel (matched by parcel key, else by centre inside the parcel). */
      const affectedOnParcel = (graphic) => {
        const attr = graphic?.attributes || {};
        const key = `${attr.district || "parcel"}-${attr.OBJECTID || attr.upi}`;
        const rings = graphic?.geometry?.rings || [];
        const out = [];
        (planReportsRef.current || []).forEach((entry) => {
          const report = entry?.report || entry;
          (report?.buildings || []).forEach((building) => {
            const onParcel =
              (building.parcelKey && building.parcelKey === key) ||
              (building.center && rings.some((ring) => pointInRing(building.center, ring)));
            if (onParcel) out.push({ building, scenario: entry?.name || "" });
          });
        });
        return out;
      };
      const parcelContent = (target) => {
        const graphic = target?.graphic;
        const attr = graphic?.attributes || {};
        const root = document.createElement("div");
        root.className = "parcel-popup";
        const table = document.createElement("table");
        table.className = "esri-widget__table";
        PARCEL_FIELDS.forEach(([field, label]) => {
          const value = attr[field];
          if (value == null || value === "") return;
          const row = table.insertRow();
          const th = document.createElement("th");
          th.className = "esri-feature-fields__field-header";
          th.textContent = label;
          const td = document.createElement("td");
          td.className = "esri-feature-fields__field-data";
          td.textContent = String(value);
          row.append(th, td);
        });
        root.appendChild(table);
        const heading = document.createElement("h4");
        heading.className = "parcel-popup-head";
        root.appendChild(heading);
        if (!(planReportsRef.current || []).length) {
          heading.textContent = "Affected buildings";
          const note = document.createElement("p");
          note.className = "parcel-popup-note";
          note.textContent = "Draw or open a reserve scenario to see buildings affected on this parcel.";
          root.appendChild(note);
          return root;
        }
        const hits = affectedOnParcel(graphic);
        heading.textContent = `Affected buildings (${hits.length})`;
        if (!hits.length) {
          const note = document.createElement("p");
          note.className = "parcel-popup-note";
          note.textContent = "No buildings on this parcel are affected by the reserve.";
          root.appendChild(note);
          return root;
        }
        const list = document.createElement("table");
        list.className = "esri-widget__table parcel-popup-buildings";
        const head = list.createTHead().insertRow();
        ["Building", "Footprint", "Affected", "Cost"].forEach((label) => {
          const th = document.createElement("th");
          th.textContent = label;
          head.appendChild(th);
        });
        const body = list.createTBody();
        hits.forEach(({ building, scenario }, index) => {
          const row = body.insertRow();
          const name = [building.name || building.use || `Building ${index + 1}`, scenario].filter(Boolean).join(" · ");
          const footprint = building.shapeArea || building.footprint;
          const cells = [
            name,
            footprint ? `${fmtNum(footprint)} m²` : "—",
            `${building.sqm ? `${fmtNum(building.sqm, 1)} m²` : "—"}${Number.isFinite(building.affectedPct) ? ` · ${fmtNum(building.affectedPct, 1)}%` : ""}`,
            building.cost > 0 ? `${fmtNum(building.cost)} RWF` : "—",
          ];
          cells.forEach((text) => {
            const td = row.insertCell();
            td.textContent = text;
          });
        });
        root.appendChild(list);
        return root;
      };
      const parcelPopup = {
        title: "{district} · {parcel_number}",
        outFields: ["*"],
        content: parcelContent,
      };
      const parcelIds = new globalThis.Map();
      /**
       * Cadastral services are hosted on ArcGIS Online, not the LRS portal, so the
       * portal token is not valid there: sending it makes even public parcel
       * services fail with "Invalid token". Query without a token first and only
       * retry with the portal token when the service says a token is required.
       */
      const parcelPost = async (url, params, timeoutMs = 15000) => {
        const send = async (token) => {
          const body = new URLSearchParams({ f: "json", ...params, ...(token ? { token } : {}) });
          const response = await fetch(url, {
            method: "POST",
            headers: { "Content-Type": "application/x-www-form-urlencoded" },
            body,
            signal: AbortSignal.timeout(timeoutMs),
          });
          return response.json();
        };
        const data = await send("");
        if (data?.error?.code !== 499) return data;
        const { token } = await signInToLrs();
        return token ? send(token) : data;
      };
      const parcelLayerId = async (name) => {
        if (parcelIds.has(name)) {
          const cached = parcelIds.get(name);
          if (cached == null) throw new Error(`Could not open ${name}`);
          return cached;
        }
        const data = await parcelPost(`${PARCELS_ROOT}/${name}/FeatureServer`, {});
        if (data.error || !(data.layers || []).length) {
          parcelIds.set(name, null);
          throw new Error(data.error?.message || `Could not open ${name}`);
        }
        const match = data.layers.find((layer) => /parcel/i.test(layer.name || "")) || data.layers[0];
        parcelIds.set(name, match.id);
        return match.id;
      };
      const parcelBoxParams = (box) => ({
        where: "1=1",
        geometry: `${box.xmin},${box.ymin},${box.xmax},${box.ymax}`,
        geometryType: "esriGeometryEnvelope",
        inSR: "4326",
        spatialRel: "esriSpatialRelIntersects",
      });
      const parcelCount = async (name, box) => {
        const id = await parcelLayerId(name);
        const data = await parcelPost(
          `${PARCELS_ROOT}/${name}/FeatureServer/${id}/query`,
          { ...parcelBoxParams(box), returnCountOnly: "true" },
        );
        if (data.error) return null;
        return Number(data.count) || 0;
      };
      const parcelFeatures = async (name, box, simplify) => {
        const id = await parcelLayerId(name);
        const features = [];
        let offset = 0;
        const span = Math.max(Math.abs(box.xmax - box.xmin), Math.abs(box.ymax - box.ymin));
        for (let page = 0; page < 4; page += 1) {
          const params = {
            ...parcelBoxParams(box),
            outSR: "4326",
            outFields: "OBJECTID,upi,province,district,sector,cell,village,parcel_number,size",
            returnGeometry: "true",
            orderByFields: "OBJECTID",
            resultOffset: String(offset),
            resultRecordCount: "2000",
          };
          if (simplify) params.maxAllowableOffset = String(Math.max(span / 900, 0.00002));
          const data = await parcelPost(
            `${PARCELS_ROOT}/${name}/FeatureServer/${id}/query`,
            params,
            20000,
          );
          if (data.error) throw new Error(data.error.message || `Could not load ${name}`);
          const pageFeatures = data.features || [];
          features.push(...pageFeatures);
          if (!data.exceededTransferLimit || !pageFeatures.length) break;
          offset += pageFeatures.length;
        }
        return features;
      };
      let parcelsOn = false;
      let parcelToken = 0;
      let parcelKey = "";
      const refreshParcels = async () => {
        const box = geographicExtent();
        const key = !parcelsOn || !box || view.scale > PARCEL_MIN_SCALE
          ? "off"
          : [box.xmin, box.ymin, box.xmax, box.ymax].map((value) => value.toFixed(4)).join(",");
        if (key === parcelKey) return;
        parcelKey = key;
        const token = ++parcelToken;
        if (key === "off") {
          parcelLayer.removeAll();
          return;
        }
        try {
          const counts = await Promise.all(PARCEL_SERVICES.map(async (name) => {
            try {
              return [name, await parcelCount(name, box)];
            } catch (error) {
              console.warn(`[LRS] Parcel count failed for ${name}`, error);
              return [name, null];
            }
          }));
          if (token !== parcelToken) return;
          const names = counts.filter(([, count]) => count == null || count > 0).map(([name]) => name);
          const batches = await Promise.all(names.map(async (name) => {
            try {
              return await parcelFeatures(name, box, true);
            } catch (error) {
              console.warn(`[LRS] Parcels failed for ${name}`, error);
              return [];
            }
          }));
          if (token !== parcelToken) return;
          const graphics = batches.flat().flatMap((feature) => {
            const rings = feature.geometry?.rings;
            if (!rings?.length) return [];
            return [new Graphic({
              geometry: new Polygon({ rings, spatialReference: { wkid: 4326 } }),
              attributes: feature.attributes,
              symbol: parcelSymbol,
              popupTemplate: parcelPopup,
            })];
          });
          parcelLayer.removeAll();
          if (graphics.length) {
            parcelLayer.addMany(graphics);
            const belowPlan = map.layers.indexOf(planLayer);
            if (belowPlan > 0) map.reorder(parcelLayer, belowPlan);
          }
        } catch (error) {
          if (token === parcelToken) parcelKey = "";
          console.warn("[LRS] Could not draw parcels", error);
        }
      };
      const setParcels = (on) => {
        parcelsOn = on;
        refreshParcels();
      };
      const planLayer = new GraphicsLayer({ id: "lrs-plan", listMode: "hide" });
      map.add(planLayer, Math.max(map.layers.indexOf(placeLayer), 0));
      const riverLayer = new FeatureLayer({
        url: `${WATER}/0`,
        id: "lrs-rivers",
        title: "Rivers",
        outFields: ["name", "type", "objectid"],
        renderer: {
          type: "simple",
          symbol: new SimpleLineSymbol({ color: [37, 99, 235, 0.95], width: 2.4, cap: "round", join: "round" }),
        },
        popupEnabled: false,
        listMode: "hide",
        visible: false,
      });
      map.add(riverLayer, Math.max(map.layers.indexOf(planLayer) - 1, 0));
      const showRivers = (on, token) => {
        riverLayer.visible = Boolean(on);
        if (token) riverLayer.customParameters = { token };
      };
      const areaRiverLayer = new GraphicsLayer({ id: "lrs-area-rivers", listMode: "hide" });
      map.add(areaRiverLayer, Math.max(map.layers.indexOf(planLayer), 0));
      let areaRiverTicket = 0;
      const clearAreaRivers = () => {
        areaRiverTicket += 1;
        areaRiverLayer.removeAll();
      };
      const loadAreaRivers = async (groups, widthM = 40) => {
        const usableGroups = (groups || [])
          .map((points) => (points || []).filter((point) => point?.length === 2))
          .filter((points) => points.length >= 2);
        const envelopes = usableGroups.map((usable) => {
          const pad = 0.005;
          return {
            xmin: Math.min(...usable.map((point) => point[0])) - pad,
            ymin: Math.min(...usable.map((point) => point[1])) - pad,
            xmax: Math.max(...usable.map((point) => point[0])) + pad,
            ymax: Math.max(...usable.map((point) => point[1])) + pad,
          };
        });
        if (!envelopes.length) {
          clearAreaRivers();
          return;
        }
        // Cheap distance check — avoid geodesicBuffer while interacting.
        const nearM = Math.max(Number(widthM) || 40, 20) / 2 + 12;
        const ticket = areaRiverTicket + 1;
        areaRiverTicket = ticket;
        try {
          const { token } = await signInToLrs();
          if (ticket !== areaRiverTicket) return;
          const pages = await Promise.all(envelopes.map(async (box) => {
            const params = new URLSearchParams({
              ...parcelBoxParams(box),
              outSR: "4326",
              outFields: "objectid,name",
              returnGeometry: "true",
              resultRecordCount: "500",
              token,
            });
            const response = await fetch(`${WATER}/0/query?${params}`, { signal: AbortSignal.timeout(20000) });
            if (!response.ok) return [];
            const data = await response.json();
            if (data.error) return [];
            return data.features || [];
          }));
          if (ticket !== areaRiverTicket) return;
          areaRiverLayer.removeAll();
          const symbol = new SimpleLineSymbol({ color: [56, 189, 248, 1], width: 3, cap: "round", join: "round" });
          const seen = new Set();
          const graphics = [];
          pages.flat().forEach((feature) => {
            const paths = feature.geometry?.paths;
            const id = feature.attributes?.objectid || feature.attributes?.OBJECTID;
            if (!paths?.length || (id && seen.has(id))) return;
            const riverPath = simplifyRing(paths[0], 48);
            if (riverPath.length < 2) return;
            const nearRoad = usableGroups.some((road) => {
              const distance = distanceToPathM(road, riverPath);
              return distance != null && distance <= nearM;
            });
            if (!nearRoad) return;
            if (id) seen.add(id);
            graphics.push(new Graphic({
              geometry: new Polyline({ paths, spatialReference: { wkid: 4326 } }),
              symbol,
              attributes: { name: feature.attributes?.name || "River" },
            }));
          });
          if (ticket === areaRiverTicket) areaRiverLayer.addMany(graphics);
        } catch (error) {
          if (ticket === areaRiverTicket) console.warn("[LRS] Area rivers failed", error);
        }
      };
      const buildingLayer = new FeatureLayer({
        url: BUILDING_FOOTPRINT_URL,
        id: "lrs-buildings",
        title: "Building footprints",
        outFields: ["objectid", "buildingname", "buildingtype"],
        renderer: {
          type: "simple",
          symbol: new SimpleFillSymbol({
            color: [153, 27, 27, 0.55],
            outline: { color: [255, 255, 255, 0.95], width: 0.7 },
          }),
        },
        popupEnabled: false,
        listMode: "hide",
        visible: false,
      });
      map.add(buildingLayer, Math.max(map.layers.indexOf(planLayer) - 1, 0));
      const showBuildings = (on, token) => {
        buildingLayer.visible = Boolean(on);
        if (token) buildingLayer.customParameters = { token };
      };
      const measureLayer = new GraphicsLayer({ id: "lrs-measure", listMode: "hide" });
      map.add(measureLayer);
      const measureLine = new SimpleLineSymbol({ color: [29, 78, 216, 1], width: 2.5, cap: "round" });
      const measureMark = new SimpleMarkerSymbol({ style: "circle", color: [29, 78, 216, 1], size: 8, outline: { color: [255, 255, 255, 1], width: 1.5 } });
      paintMeasure = (committed, hover) => {
        measureLayer.removeAll();
        map.reorder(measureLayer, map.layers.length - 1);
        const path = hover ? [...committed, hover] : committed;
        committed.forEach((point) => {
          measureLayer.add(new Graphic({
            geometry: new Point({ longitude: point[0], latitude: point[1] }),
            symbol: measureMark,
          }));
        });
        if (path.length < 2) return;
        measureLayer.add(new Graphic({
          geometry: new Polyline({ paths: [path], spatialReference: { wkid: 4326 } }),
          symbol: measureLine,
        }));
        const start = path[path.length - 2];
        const end = path[path.length - 1];
        const km = pathLengthM([start, end]) / 1000;
        measureLayer.add(new Graphic({
          geometry: new Point({ longitude: (start[0] + end[0]) / 2, latitude: (start[1] + end[1]) / 2 }),
          symbol: new TextSymbol({
            text: `${km.toLocaleString("en-RW", { minimumFractionDigits: 2, maximumFractionDigits: 3 })} km`,
            color: [15, 23, 42, 1],
            haloColor: [255, 255, 255, 0.95],
            haloSize: 2,
            font: { size: 12, weight: "bold" },
            yoffset: 14,
          }),
        }));
      };
      paintMeasureHover = (longitude, latitude) => {
        if (!planMeasureRef.current || measurePoints.length !== 1) return;
        paintMeasure(measurePoints, [longitude, latitude]);
      };
      const clearMeasure = () => {
        measurePoints = [];
        measureLayer.removeAll();
      };
      const planFill = new SimpleFillSymbol({ color: [251, 182, 193, 0.38], outline: { color: [244, 114, 182, 0.9], width: 1 } });
      const planLineSymbol = new SimpleLineSymbol({ color: [30, 41, 59, 1], width: 2.4, style: "short-dash" });
      const planHit = new SimpleFillSymbol({ color: [249, 115, 22, 0.55], outline: { color: [194, 65, 12, 1], width: 1 } });
      const planMark = (color) => new SimpleMarkerSymbol({ style: "circle", color, size: 11, outline: { color: [255, 255, 255], width: 2 } });
      const planBuildingFill = new SimpleFillSymbol({ color: [153, 27, 27, 0.9], outline: { color: [127, 29, 29, 1], width: 1 } });
      const reservePolygon = (vertices, widthM) => {
        if (!vertices || vertices.length < 2) return null;
        const width = Math.max(Number(widthM) || 0, 1);
        const line = new Polyline({ paths: [vertices], spatialReference: { wkid: 4326 } });
        try {
          const buffered = geometryEngine.geodesicBuffer(line, width / 2, "meters");
          const polygon = Array.isArray(buffered) ? buffered[0] : buffered;
          if (polygon?.rings?.length) return polygon;
        } catch {
          /* fall through to a straight rectangle */
        }
        if (vertices.length !== 2) return null;
        return new Polygon({ rings: [rectangleRing(vertices[0], vertices[1], width)], spatialReference: { wkid: 4326 } });
      };
      const drawReserve = (vertices, widthM) => {
        planLayer.removeAll();
        if (!vertices?.length) return null;
        const polygon = reservePolygon(vertices, widthM);
        if (polygon) planLayer.add(new Graphic({ geometry: polygon, symbol: planFill }));
        if (vertices.length > 1) {
          planLayer.add(new Graphic({
            geometry: new Polyline({ paths: [vertices], spatialReference: { wkid: 4326 } }),
            symbol: planLineSymbol,
          }));
        }
        vertices.forEach((point, index) => {
          const color = index === 0 ? [22, 163, 74, 1] : index === vertices.length - 1 ? [220, 38, 38, 1] : [255, 255, 255, 1];
          planLayer.add(new Graphic({
            geometry: new Point({ longitude: point[0], latitude: point[1] }),
            attributes: { planVertex: index },
            symbol: planMark(color),
          }));
        });
        return polygon;
      };
      const PLAN_INK = [[37, 99, 235], [22, 163, 74], [217, 119, 6], [124, 58, 237], [220, 38, 38]];
      const riverSymbol = new SimpleLineSymbol({ color: [37, 99, 235, 1], width: 3, cap: "round", join: "round" });
      const paintRivers = (rivers) => {
        (rivers || []).forEach((river) => {
          if (!river?.path || river.path.length < 2) return;
          planLayer.add(new Graphic({
            geometry: new Polyline({ paths: [river.path], spatialReference: { wkid: 4326 } }),
            symbol: riverSymbol,
            attributes: { river: river.key || river.name },
          }));
        });
      };
      const focusPlanPath = (vertices, widthM) => {
        const path = (vertices || []).filter((point) => point?.length === 2);
        if (path.length < 2) return;
        const line = new Polyline({
          paths: [path],
          spatialReference: { wkid: 4326 },
        });
        const polygon = reservePolygon(path, widthM);
        view
          .goTo({ target: polygon || line, padding: 64 }, { duration: 650 })
          .catch(() => {});
      };
      const ringPolygon = (ring) => {
        if (!ring?.length) return null;
        const closed =
          ring[0][0] === ring[ring.length - 1][0] &&
          ring[0][1] === ring[ring.length - 1][1]
            ? ring
            : [...ring, ring[0]];
        return new Polygon({
          rings: [closed],
          spatialReference: { wkid: 4326 },
        });
      };
      /** Redraw parcel/building hits saved on a scenario report. */
      const paintPlanReport = (report) => {
        (report?.parcels || []).forEach((parcel) => {
          const geom = ringPolygon(parcel.ring);
          if (geom)
            planLayer.add(new Graphic({ geometry: geom, attributes: { parcelKey: parcel.key }, symbol: planHit }));
        });
        (report?.buildings || []).forEach((building) => {
          const geom = ringPolygon(building.hitRing || building.ring);
          if (geom)
            planLayer.add(
              new Graphic({ geometry: geom, symbol: planBuildingFill }),
            );
        });
        paintRivers(report?.rivers);
      };
      const showPlanOptions = (options, activeId) => {
        planLayer.removeAll();
        const drawn = [];
        (options || []).forEach((option, index) => {
          const path = (option.vertices || []).filter((point) => point?.length === 2);
          if (path.length < 2) return;
          const ink = PLAN_INK[index % PLAN_INK.length];
          const active = option.id === activeId;
          const polygon = reservePolygon(path, option.width);
          if (polygon) {
            planLayer.add(new Graphic({
              geometry: polygon,
              symbol: new SimpleFillSymbol({
                color: [...ink, active ? 0.24 : 0.1],
                outline: { color: [...ink, active ? 1 : 0.7], width: active ? 2.4 : 1.2 },
              }),
            }));
            drawn.push(polygon);
          }
          planLayer.add(new Graphic({
            geometry: new Polyline({ paths: [path], spatialReference: { wkid: 4326 } }),
            symbol: new SimpleLineSymbol({ color: [...ink, 1], width: active ? 3 : 1.6, style: active ? "solid" : "short-dash" }),
          }));
          drawn.push(new Polyline({ paths: [path], spatialReference: { wkid: 4326 } }));
          if (!activeId) paintRivers(option.report?.rivers);
        });
        if (activeId) {
          const active = (options || []).find((option) => option.id === activeId);
          if (active) {
            paintPlanReport(active.report);
            focusPlanPath(active.vertices, active.width);
          }
        } else if (drawn.length) {
          view.goTo({ target: drawn, padding: 72 }, { duration: 650 }).catch(() => {});
        }
      };
      let planSettled = false;
      paintPlanPreview = (longitude, latitude) => {
        if (dragIndex >= 0 && dragVertices && dragStartVertices && dragOrigin) {
          if ((planVertexModeRef.current || "move") === "shift") {
            const dx = longitude - dragOrigin[0];
            const dy = latitude - dragOrigin[1];
            dragVertices = dragStartVertices.map(([x, y]) => [x + dx, y + dy]);
            drawReserve(dragVertices, planWidthRef.current);
            return;
          }
          const end = dragIndex === 0 || dragIndex === dragVertices.length - 1;
          const snapped = planSnapPointRef.current?.(longitude, latitude, end);
          dragVertices[dragIndex] = snapped || [longitude, latitude];
          drawReserve(dragVertices, planWidthRef.current);
          return;
        }
        if (planSettled || !planDrawRef.current) return;
        const base = planVerticesRef.current || [];
        if (!base.length) return;
        const snapped = planSnapPointRef.current?.(longitude, latitude, false);
        drawReserve([...base, snapped || [longitude, latitude]], planWidthRef.current);
      };
      const assetInside = (geometry, polygon) => {
        if (!geometry) return false;
        try {
          return geometryEngine.intersects(geometry, polygon);
        } catch {
          return false;
        }
      };
      const footprintFeatures = async (box) => {
        const features = [];
        let offset = 0;
        for (let page = 0; page < 5; page += 1) {
          const data = await parcelPost(
            `${BUILDING_FOOTPRINT_URL}/query`,
            {
              ...parcelBoxParams(box),
              outSR: "4326",
              outFields: "*",
              returnGeometry: "true",
              resultOffset: String(offset),
              resultRecordCount: "2000",
            },
            20000,
          );
          if (data.error) throw new Error(data.error.message || "Could not load building footprints");
          const pageFeatures = data.features || [];
          features.push(...pageFeatures);
          if (!data.exceededTransferLimit || !pageFeatures.length) break;
          offset += pageFeatures.length;
        }
        return features;
      };
      const LAND_PRICE_FIELDS =
        "province,district,sector,cell,village,minimum,average,maximum,year,p_d_s_c_v_key";
      const landPriceQuery = async (params) => {
        const { token } = await signInToLrs();
        const features = [];
        let offset = 0;
        for (let page = 0; page < 8; page += 1) {
          const body = new URLSearchParams({
            f: "json",
            outFields: LAND_PRICE_FIELDS,
            resultOffset: String(offset),
            resultRecordCount: "2000",
            token,
            ...params,
          });
          const response = await fetch(`${LAND_PRICE_URL}/query`, {
            method: "POST",
            headers: { "Content-Type": "application/x-www-form-urlencoded" },
            body,
            signal: AbortSignal.timeout(25000),
          });
          if (!response.ok) throw new Error(`Land prices failed ${response.status}`);
          const data = await response.json();
          if (data.error) throw new Error(data.error.message || "Could not load land reference prices");
          const pageFeatures = data.features || [];
          features.push(...pageFeatures);
          if (!data.exceededTransferLimit || !pageFeatures.length) break;
          offset += pageFeatures.length;
        }
        return features;
      };
      /** Village price polygons around the reserve (land_reference_prices). */
      const landPriceFeatures = async (box) =>
        landPriceQuery({
          ...parcelBoxParams(box),
          outSR: "4326",
          returnGeometry: "true",
        });
      /** Attribute lookup when the spatial box misses a village (or geometry is absent). */
      const landPriceByAdmin = async (parcels) => {
        const villages = [
          ...new Set(
            parcels
              .map((parcel) => String(parcel.village || "").trim())
              .filter(Boolean),
          ),
        ].slice(0, 40);
        if (!villages.length) return [];
        const escape = (value) => String(value).replace(/'/g, "''");
        const where =
          villages.length === 1
            ? `village = '${escape(villages[0])}'`
            : `village IN (${villages.map((name) => `'${escape(name)}'`).join(",")})`;
        return landPriceQuery({ where, returnGeometry: "false" });
      };
      const adminText = (value) =>
        String(value ?? "")
          .trim()
          .toLowerCase()
          .normalize("NFD")
          .replace(/[\u0300-\u036f]/g, "")
          .replace(/[\s_-]+/g, " ");
      const sameAdmin = (left, right) => {
        const a = adminText(left);
        const b = adminText(right);
        return Boolean(a) && Boolean(b) && a === b;
      };
      const toPriceRow = (feature) => {
        const attr = feature.attributes || {};
        const price = Number(attr.maximum);
        if (!(price > 0)) return null;
        const rings = geographicRings(feature.geometry?.rings);
        return {
          attr,
          price,
          year: Number(attr.year) || 0,
          polygon: rings.length
            ? new Polygon({ rings, spatialReference: { wkid: 4326 } })
            : null,
        };
      };
      /** Prefer the most specific admin match; loosen cell/sector if needed; newest year wins ties. */
      const byName = (parcel, villages) => {
        if (!adminText(parcel.village)) return null;
        const candidates = villages.filter((item) =>
          sameAdmin(item.attr.village, parcel.village),
        );
        if (!candidates.length) return null;
        const pick = (rows) => {
          if (!rows.length) return null;
          rows.sort((a, b) => b.year - a.year);
          const topYear = rows.filter((row) => row.year === rows[0].year);
          const prices = new Set(topYear.map((row) => row.price));
          if (prices.size > 1) return null;
          return topYear[0];
        };
        const levels = [
          ["district", "sector", "cell"],
          ["district", "sector"],
          ["district", "cell"],
          ["district"],
          ["sector", "cell"],
          ["sector"],
          ["cell"],
          [],
        ];
        for (const keys of levels) {
          if (keys.some((key) => !adminText(parcel[key]))) continue;
          const rows = candidates.filter((item) =>
            keys.every((key) => sameAdmin(item.attr[key], parcel[key])),
          );
          const hit = pick(rows);
          if (hit) return hit;
        }
        return null;
      };
      /** Gives each parcel the maximum village price (RWF/m²) where its affected part lies. */
      const priceParcels = async (parcels, box) => {
        if (!parcels.length) return { loaded: false, error: "" };
        let rows = [];
        try {
          const [spatial, byAdmin] = await Promise.all([
            landPriceFeatures(box).catch((error) => {
              console.warn("[LRS] Spatial land prices failed", error);
              return [];
            }),
            landPriceByAdmin(parcels).catch((error) => {
              console.warn("[LRS] Attribute land prices failed", error);
              return [];
            }),
          ]);
          rows = [...spatial, ...byAdmin];
          if (!rows.length) {
            return {
              loaded: false,
              error: "Land reference prices returned no villages for this reserve",
            };
          }
        } catch (error) {
          console.warn("[LRS] Land reference prices failed", error);
          return { loaded: false, error: error.message || "Land reference prices could not be loaded" };
        }
        const villages = rows
          .map(toPriceRow)
          .filter(Boolean)
          .sort((a, b) => b.year - a.year);
        parcels.forEach((parcel) => {
          let match = null;
          if (parcel.hitCenter) {
            const point = new Point({
              longitude: parcel.hitCenter[0],
              latitude: parcel.hitCenter[1],
            });
            match = villages.find((item) => {
              if (!item.polygon) return false;
              try {
                return (
                  geometryEngine.contains(item.polygon, point) ||
                  geometryEngine.intersects(item.polygon, point)
                );
              } catch {
                return false;
              }
            });
          }
          if (!match) match = byName(parcel, villages);
          if (!match) return;
          parcel.priceSqm = match.price;
          parcel.priceVillage = match.attr.village || "";
          parcel.priceCell = match.attr.cell || "";
          parcel.priceSector = match.attr.sector || "";
          parcel.priceDistrict = match.attr.district || "";
          parcel.priceYear = match.attr.year ?? "";
          parcel.priceKey = match.attr.p_d_s_c_v_key || "";
        });
        return { loaded: true, error: "" };
      };
      const geographicRings = (rings) => (rings || []).map((ring) => {
        if (!ring?.length || Math.abs(ring[0][0]) <= 180) return ring;
        return ring.map((point) => {
          const [lon, lat] = webMercatorUtils.xyToLngLat(point[0], point[1]);
          return [lon, lat];
        });
      });
      const recordedFootprint = (attr) =>
        [attr.Shape__Area, attr.shape__area, attr.SHAPE__Area, attr.area_new, attr.area, attr.size]
          .map(Number)
          .find((value) => value > 1 && value < 2000000) || 0;
      /** Official full building area from SHAPE__Area (m²). */
      const shapeAreaOf = (attr) => {
        if (!attr) return 0;
        const key = Object.keys(attr).find(
          (name) => name.toLowerCase() === "shape__area",
        );
        const value = Number(key ? attr[key] : attr.Shape__Area);
        return value > 1 && value < 2000000 ? value : 0;
      };
      const estimatePlan = async (vertices, widthM) => {
        planSettled = true;
        const path = (vertices || []).filter((point) => point?.length === 2);
        const polygon = drawReserve(path, widthM);
        if (!polygon) throw new Error("Draw at least two points, then finish the line.");
        const lengthM = pathLengthM(path);
        const width = Math.max(Number(widthM) || 0, 1);
        let corridorSqm = lengthM * width;
        try {
          corridorSqm = Math.abs(geometryEngine.geodesicArea(polygon, "square-meters")) || corridorSqm;
        } catch {
          /* length × width stays as the corridor area */
        }
        const ring = polygon.rings[0];
        const pad = 0.0003;
        const box = {
          xmin: Math.min(...ring.map((point) => point[0])) - pad,
          ymin: Math.min(...ring.map((point) => point[1])) - pad,
          xmax: Math.max(...ring.map((point) => point[0])) + pad,
          ymax: Math.max(...ring.map((point) => point[1])) + pad,
        };
        const counts = await Promise.all(PARCEL_SERVICES.map(async (name) => {
          try {
            return [name, await parcelCount(name, box)];
          } catch (error) {
            console.warn(`[LRS] Parcel count failed for ${name}`, error);
            return [name, null];
          }
        }));
        const names = counts.filter(([, count]) => count == null || count > 0).map(([name]) => name);
        const batches = await Promise.all(names.map(async (name) => {
          try {
            return await parcelFeatures(name, box);
          } catch (error) {
            console.warn(`[LRS] Parcels failed for ${name}`, error);
            return [];
          }
        }));
        const parcels = [];
        batches.flat().forEach((feature) => {
          const rings = feature.geometry?.rings;
          if (!rings?.length) return;
          const geom = new Polygon({ rings, spatialReference: { wkid: 4326 } });
          let hit = null;
          try {
            if (!geometryEngine.intersects(geom, polygon)) return;
            hit = geometryEngine.intersect(geom, polygon);
          } catch {
            return;
          }
          let sqm = 0;
          try {
            sqm = hit?.rings ? Math.abs(geometryEngine.geodesicArea(hit, "square-meters")) : 0;
          } catch {
            return;
          }
          if (!sqm || sqm < 0.05) return;
          const attr = feature.attributes || {};
          const ring = simplifyRing(rings[0], 120);
          const distanceM = distanceToPathM(path, ring);
          const centroid = hit?.centroid;
          parcels.push({
            hitCenter: centroid ? [centroid.longitude ?? centroid.x, centroid.latitude ?? centroid.y] : null,
            key: `${attr.district || "parcel"}-${attr.OBJECTID || attr.upi || parcels.length}`,
            upi: attr.upi || "",
            parcelNumber: attr.parcel_number ?? "",
            province: attr.province || "",
            district: attr.district || "",
            sector: attr.sector || "",
            cell: attr.cell || "",
            village: attr.village || "",
            recordedSize: attr.size ?? "",
            ring,
            distanceM,
            sqm,
            cost: 0,
          });
          planLayer.add(new Graphic({ geometry: hit, attributes: { parcelKey: parcels[parcels.length - 1].key }, symbol: planHit }));
        });
        parcels.sort((a, b) => b.sqm - a.sqm);
        const landPrices = await priceParcels(parcels, box);
        let footprintCount = null;
        let loadedFootprints = [];
        try {
          loadedFootprints = await footprintFeatures(box);
          footprintCount = loadedFootprints.length;
        } catch (error) {
          console.warn("[LRS] Building footprints failed", error);
        }
        // Affected % = (intersect / SHAPE__Area) × 100. Keep any real overlap.
        const buildings = [];
        if (footprintCount > 0) loadedFootprints.forEach((feature) => {
          const attr = feature.attributes || {};
          const rings = geographicRings(feature.geometry?.rings);
          if (!rings.length) return;
          let sqm = 0;
          let footprint = 0;
          let affectedPct = null;
          let drawGeom = null;
          let hitRing = null;
          try {
            const geom = new Polygon({ rings, spatialReference: { wkid: 4326 } });
            const shapeArea = shapeAreaOf(attr);
            let geodesicFull = 0;
            try {
              geodesicFull =
                Math.abs(geometryEngine.geodesicArea(geom, "square-meters")) ||
                0;
            } catch {
              geodesicFull = 0;
            }
            // Full building area: SHAPE__Area first.
            footprint =
              shapeArea > 1
                ? shapeArea
                : recordedFootprint(attr) || geodesicFull;
            if (!(footprint > 0.05)) return;
            if (!geometryEngine.intersects(geom, polygon)) return;
            const hit = geometryEngine.intersect(geom, polygon);
            if (!hit?.rings?.length) return;
            let takenGeodesic = 0;
            try {
              takenGeodesic = Math.abs(
                geometryEngine.geodesicArea(hit, "square-meters"),
              );
            } catch {
              takenGeodesic = 0;
            }
            // Keep the building if the clip has any real area.
            if (!(takenGeodesic >= 0.05) && !(geodesicFull >= 0.05)) return;
            if (!(takenGeodesic >= 0.05)) return;
            // Map clip into SHAPE__Area units when both areas are known.
            if (shapeArea > 1 && geodesicFull > 0.05) {
              const ratio = Math.min(1, takenGeodesic / geodesicFull);
              sqm = shapeArea * ratio;
              affectedPct = ratio * 100;
            } else {
              sqm = Math.min(takenGeodesic, footprint);
              affectedPct = Math.min(100, (sqm / footprint) * 100);
            }
            drawGeom = hit;
            hitRing = simplifyRing(hit.rings[0], 80);
          } catch {
            return;
          }
          if (!(sqm > 0) || !Number.isFinite(affectedPct)) return;
          const ring = simplifyRing(rings[0], 100);
          const center = ring?.length
            ? [ring.reduce((sum, point) => sum + point[0], 0) / ring.length, ring.reduce((sum, point) => sum + point[1], 0) / ring.length]
            : null;
          const distanceM = ring ? distanceToPathM(path, ring) : null;
          const type = attr.buildingtype || attr.BuildingType || "";
          buildings.push({
            key: `footprint-${attr.objectid || attr.OBJECTID || buildings.length}`,
            upi: "",
            name: attr.buildingname || attr.BuildingName || "",
            use: type || attr.buildingcategory || attr.BuildingCategory || "",
            district: "",
            kind: "footprint",
            height: Number(attr.buildingheight || attr.BuildingHeight) || null,
            footprint,
            shapeArea: footprint,
            affectedPct,
            near: false,
            ring,
            hitRing,
            center,
            distanceM,
            sqm,
            cost: 0,
          });
          if (drawGeom?.rings) planLayer.add(new Graphic({ geometry: drawGeom, symbol: planBuildingFill }));
        });
        buildings.sort((a, b) => b.sqm - a.sqm);
        // Link each footprint to the cadastral parcel that contains its center.
        buildings.forEach((building) => {
          if (!building.center) return;
          const host = parcels.find(
            (parcel) =>
              parcel.ring?.length && pointInRing(building.center, parcel.ring),
          );
          if (!host) return;
          building.upi = host.upi || host.parcelNumber || "";
          building.parcelKey = host.key;
          if (host.priceSqm) {
            building.landPriceSqm = host.priceSqm;
            building.priceVillage = host.priceVillage;
          }
        });
        const samplePoint = (geometry) => {
          if (!geometry) return null;
          if (geometry.longitude != null && geometry.latitude != null) return [geometry.longitude, geometry.latitude];
          if (geometry.x != null && geometry.y != null) return [geometry.x, geometry.y];
          const ring = geometry.rings?.[0];
          if (ring?.length) return [ring[0][0], ring[0][1]];
          const line = geometry.paths?.[0];
          if (line?.length) return [line[Math.floor(line.length / 2)][0], line[Math.floor(line.length / 2)][1]];
          return null;
        };
        const hidden = new Set(hiddenRef.current || []);
        const assets = [];
        const seenAsset = new Set();
        const eventOf = (layerId, oid) => (eventsRef.current || []).find((item) => item.layerId === layerId && String(item.oid) === String(oid));
        for (let index = 0; index < lrsLayers.length; index += 1) {
          const layer = lrsLayers[index];
          const def = LRS_LAYER_DEFS[index];
          if (!layer || layer === "pending" || !def || !layer.visible || hidden.has(def.id)) continue;
          const graphics = layer.queryFeatures
            ? (await layer.queryFeatures({ where: "1=1", outFields: ["*"], returnGeometry: true }).catch(() => null))?.features || []
            : layer.graphics?.toArray?.() || [];
          graphics.forEach((graphic) => {
            if (def.route && graphic.attributes?.part === "casing") return;
            if (!assetInside(graphic.geometry, polygon)) return;
            const oid = graphic.attributes?.oid ?? graphic.attributes?.OBJECTID ?? "";
            const routeId = graphic.attributes?.rid || "";
            const key = def.route ? `road-${routeId}` : `${def.id}-${oid}`;
            if (seenAsset.has(key)) return;
            seenAsset.add(key);
            const event = eventOf(def.id, oid);
            const at = samplePoint(graphic.geometry);
            assets.push({
              key,
              layer: def.title,
              layerId: def.id,
              oid,
              route: routeId || "",
              road: Boolean(def.route),
              value: graphic.attributes?.tone || event?.typeKey || "",
              name: event?.name || (def.route ? routeId : ""),
              measure: event?.measure ?? null,
              distanceM: at ? distanceToPathM(path, at) : null,
              details: (event?.details || []).map((pair) => pair.join(": ")).join(" · "),
            });
          });
        }
        const parcelSqm = parcels.reduce((sum, parcel) => sum + parcel.sqm, 0);
        const buildingSqm = buildings.reduce((sum, building) => sum + (building.sqm || 0), 0);
        let rivers = null;
        try {
          const { token } = await signInToLrs();
          const params = new URLSearchParams({
            ...parcelBoxParams(box),
            outSR: "4326",
            outFields: "objectid,name,type",
            returnGeometry: "true",
            resultRecordCount: "200",
            token,
          });
          const response = await fetch(`${WATER}/0/query?${params}`, { signal: AbortSignal.timeout(20000) });
          if (response.ok) {
            const data = await response.json();
            if (!data.error) {
              rivers = [];
              const alignment = new Polyline({ paths: [path], spatialReference: { wkid: 4326 } });
              const riverLine = new SimpleLineSymbol({ color: [37, 99, 235, 1], width: 3, cap: "round", join: "round" });
              (data.features || []).forEach((feature) => {
                const paths = feature.geometry?.paths;
                if (!paths?.length) return;
                const line = new Polyline({ paths, spatialReference: { wkid: 4326 } });
                let crosses = false;
                try { crosses = geometryEngine.intersects(line, polygon) || geometryEngine.intersects(line, alignment); } catch { crosses = false; }
                if (!crosses) return;
                const attr = feature.attributes || {};
                const river = {
                  key: `river-${attr.objectid || attr.OBJECTID || rivers.length}`,
                  name: attr.name || "River",
                  path: simplifyRing(paths[0], 160),
                };
                rivers.push(river);
                planLayer.add(new Graphic({ geometry: line, symbol: riverLine, attributes: { river: river.key } }));
                parcels.forEach((parcel) => {
                  if (!parcel.ring?.length) return;
                  const geom = new Polygon({ rings: [[...parcel.ring, parcel.ring[0]]], spatialReference: { wkid: 4326 } });
                  let onParcel = false;
                  try { onParcel = geometryEngine.intersects(geom, line); } catch { onParcel = false; }
                  if (!onParcel) return;
                  parcel.rivers = parcel.rivers || [];
                  if (!parcel.rivers.includes(river.name)) parcel.rivers.push(river.name);
                });
              });
            }
          }
        } catch (error) {
          console.warn("[LRS] Rivers failed", error);
        }
        return {
          lengthM,
          widthM: width,
          corridorSqm,
          parcels,
          buildings,
          footprintCount,
          rivers,
          assets,
          parcelSqm,
          buildingSqm,
          landPrices,
        };
      };
      view.watch("stationary", (isStationary) => {
        if (isStationary) refreshParcels();
      });
      /** Yellow outline on the active parcel (replaces the previous one). */
      function markPlanParcel(polygon, key) {
        const stale = planLayer.graphics.filter((graphic) => graphic.attributes?.focusParcel).toArray();
        if (stale.length) planLayer.removeMany(stale);
        planLayer.add(new Graphic({
          geometry: polygon,
          attributes: { focusParcel: key || true },
          symbol: new SimpleFillSymbol({
            color: [250, 204, 21, 0.28],
            outline: { color: [202, 138, 4, 1], width: 3 },
          }),
        }));
      }
      const focusPlanParcel = (parcel) => {
        const ring = parcel?.ring;
        if (!ring?.length) return;
        const closed = ring[0][0] === ring[ring.length - 1][0] && ring[0][1] === ring[ring.length - 1][1] ? ring : [...ring, ring[0]];
        const polygon = new Polygon({ rings: [closed], spatialReference: { wkid: 4326 } });
        markPlanParcel(polygon, parcel.key);
        view.goTo(polygon.extent.expand(2.2), { duration: 600 }).catch(() => {});
      };
      const clearPlan = () => {
        planSettled = false;
        dragIndex = -1;
        dragVertices = null;
        dragStartVertices = null;
        dragOrigin = null;
        planLayer.removeAll();
      };
      const setPavementMode = (on, onPick) => {
        pavementOn = Boolean(on);
        pavementPick = onPick || null;
        pmsLayer.visible = pavementOn;
        if (!pavementOn) pmsLayer.removeAll();
      };
      const showPavement = (segments) => {
        pmsLayer.removeAll();
        if (!pavementOn || !segments?.length) return;
        const graphics = [];
        segments.forEach((segment) => {
          const active = routeRef.current;
          const sameRoute = Boolean(active && segment.routeId && routeKey(segment.routeId) === routeKey(active.id));
          const line = (sameRoute ? lineOnRoute(Number(segment.from), Number(segment.to)) : null)
            || nativeLine(segment.geometry)
            || ((segment.paths || []).some((path) => path.length > 1)
              ? new Polyline({ paths: (segment.paths || []).filter((path) => path.length > 1), spatialReference: { wkid: 4326 } })
              : null);
          if (!line) return;
          const color = PMS_COLORS[segment.className] || PMS_COLORS.unknown;
          const onRoute = Boolean(segment.onRoute || segment.priority);
          if (onRoute) {
            graphics.push(new Graphic({
              geometry: line,
              attributes: { pid: segment.id },
              symbol: new SimpleLineSymbol({
                color: [255, 255, 255, 0.9],
                width: 5.2,
                cap: "round",
                join: "round",
              }),
            }));
          }
          if (segment.selected) {
            graphics.push(new Graphic({
              geometry: line,
              attributes: { pid: segment.id },
              symbol: new SimpleLineSymbol({
                color: [250, 204, 21, 0.98],
                width: 7.4,
                cap: "round",
                join: "round",
              }),
            }));
          }
          graphics.push(new Graphic({
            geometry: line,
            attributes: { pid: segment.id },
              symbol: new SimpleLineSymbol({
                color,
                width: segment.selected ? 5 : 4.5,
                cap: "round",
                join: "round",
              }),
          }));
        });
        if (graphics.length) pmsLayer.addMany(graphics);
        map.reorder(pmsLayer, map.layers.length - 1);
      };
      const focusPavement = (paths) => {
        const usable = (paths || []).filter((path) => path.length > 1);
        if (!usable.length) return;
        const line = new Polyline({ paths: usable, spatialReference: { wkid: 4326 } });
        view.goTo(line, { duration: 650 }).catch(() => {});
      };
      api.current = { view, map, overlay, projectLayer, analysisLayer, segmentLayer, compareLayer, accidentLayer, compareCursorLayer, cursorLayer, hereLayer, placeLayer, lrsLayers, layerViews, applyRouteEffect, refreshExtent, reloadLayer, paintHotspots, ensureAccidents, hotspotLayer, alignLines, raiseEditLayers, drawFeatures, showRouteLayer, setParcels, drawReserve, showPlanOptions, focusPlanPath, paintRivers, focusPlanParcel, showRivers, showBuildings, loadAreaRivers, clearAreaRivers, clearPlan, clearMeasure, estimatePlan, mapExtent: geographicExtent, setPavementMode, showPavement, focusPavement, FeatureLayer, Graphic, Polyline, Point, geometryEngine, SimpleLineSymbol, SimpleMarkerSymbol, SimpleFillSymbol, TextSymbol, route: null };
      if (mapApi) mapApi.current = api.current;
      setReady(true);
    });
    return () => {
      cancelled = true;
      if (mapApi) mapApi.current = null;
      view?.destroy();
    };
  }, [signedIn]);

  useEffect(() => {
    const bag = api.current;
    if (!bag) return;
    if (pavement) {
      bag.overlay.removeAll();
      bag.overlay.visible = false;
      return;
    }
    bag.overlay.visible = true;
    if (!route) {
      bag.route = null;
      bag.overlay.removeAll();
      return;
    }
    bag.route = route;
    const { view, overlay, Graphic, Polyline, Point, SimpleMarkerSymbol, SimpleLineSymbol, TextSymbol } = bag;
    overlay.removeAll();
    const curved = (route.geometries || []).map((geom) => {
      const rawX = geom.curvePaths?.[0]?.[0]?.[0] ?? geom.paths?.[0]?.[0]?.[0];
      const spatialReference = Math.abs(rawX || 0) > 180 ? { wkid: 102100 } : { wkid: 4326 };
      return new Polyline(geom.curvePaths ? { curvePaths: geom.curvePaths, spatialReference } : { paths: geom.paths, spatialReference });
    });
    const line = curved[0] || new Polyline({ paths: [route.vertices], spatialReference: { wkid: 4326 } });
    const halo = new SimpleLineSymbol({
      color: editing ? [180, 83, 9, 0.28] : [0, 255, 255, 0.35],
      width: editing ? 8 : 14,
      cap: "round",
      join: "round",
    });
    const ink = new SimpleLineSymbol({
      color: editing ? [251, 191, 36, 0.82] : [0, 255, 255, 1],
      width: editing ? 3.2 : 5,
      cap: "round",
      join: "round",
    });
    curved.forEach((geometry) => {
      overlay.add(new Graphic({ geometry, symbol: halo }));
      overlay.add(new Graphic({ geometry, symbol: ink }));
    });
    const markTerminus = (measure, color, label) => {
      const at = pointAtMeasure(route.vertices, route.measures, measure)
        || (measure === 0 ? route.vertices?.[0] : route.vertices?.[route.vertices.length - 1]);
      if (!at) return;
      const geometry = new Point({ longitude: at[0], latitude: at[1] });
      overlay.add(new Graphic({
        geometry,
        symbol: new SimpleMarkerSymbol({ style: "circle", color, size: 14, outline: { color: [255, 255, 255], width: 2 } }),
      }));
      overlay.add(new Graphic({
        geometry,
        symbol: new TextSymbol({
          text: label,
          color: [15, 23, 42, 1],
          haloColor: [255, 255, 255, 1],
          haloSize: 2,
          font: { size: 11, weight: "bold", family: "sans-serif" },
          yoffset: 16,
        }),
      }));
    };
    markTerminus(0, [22, 163, 74, 0.98], "Start");
    markTerminus(route.lengthKm || 0, [220, 38, 38, 0.98], "End");
    // Keep network highlight in sync with the cyan overlay.
    bag.applyRouteEffect?.(route, bag.compareRoute || null);
    const target = curved.length ? curved : line;
    const zoomKey = `${route.id}:${editing ? "edit" : "chart"}`;
    if (zoomedRoute.current === zoomKey) return;
    zoomedRoute.current = zoomKey;
    const label = `${route.id}${route.trajectory && route.trajectory !== route.id ? ` · ${route.trajectory}` : ""}`;
    const started = performance.now();
    console.info(`[LRS] Zooming to route ${label}…`);
    focusRef.current?.(`Zooming to ${label}…`);
    view.goTo({ target, padding: 48 }, { duration: 380, easing: "ease-out" })
      .then(() => {
        console.info(`[LRS] Route ${label} highlighted and in view (${Math.round(performance.now() - started)} ms, ${route.lengthKm.toFixed(2)} km).`);
      })
      .catch((error) => {
        if (error?.name !== "AbortError") console.warn(`[LRS] Could not zoom to route ${label}`, error);
      })
      .finally(() => focusRef.current?.(null));
  }, [route, ready, editing, pavement]);

  useEffect(() => {
    const bag = api.current;
    if (!bag?.analysisLayer) return;
    const { view, analysisLayer, Graphic, Point, Polyline, geometryEngine, SimpleFillSymbol, SimpleLineSymbol, SimpleMarkerSymbol } = bag;
    analysisLayer.removeAll();
    if (!analysis?.origin) return;
    const origin = new Point({ longitude: analysis.origin[0], latitude: analysis.origin[1] });
    const circle = geometryEngine.geodesicBuffer(origin, analysis.radiusM, "meters");
    analysisLayer.add(new Graphic({
      geometry: circle,
      symbol: new SimpleFillSymbol({ color: [56, 189, 248, 0.12], outline: { color: [14, 165, 233, 0.95], width: 1.5, style: "dash" } }),
    }));
    (analysis.results || []).forEach((item, index) => {
      const nearest = new Point({ longitude: item.point[0], latitude: item.point[1] });
      const first = index === 0;
      analysisLayer.add(new Graphic({
        geometry: new Polyline({ paths: [[analysis.origin, item.point]], spatialReference: { wkid: 4326 } }),
        symbol: new SimpleLineSymbol({ color: first ? [250, 204, 21, 1] : [255, 255, 255, 0.8], width: first ? 2 : 1, style: "short-dash" }),
      }));
      analysisLayer.add(new Graphic({
        geometry: nearest,
        symbol: new SimpleMarkerSymbol({ style: "circle", size: first ? 8 : 6, color: first ? [250, 204, 21, 1] : [255, 255, 255, 0.95], outline: { color: [15, 23, 42], width: 1 } }),
      }));
    });
    analysisLayer.add(new Graphic({
      geometry: origin,
      symbol: new SimpleMarkerSymbol({ style: "circle", size: 10, color: [14, 165, 233, 1], outline: { color: [255, 255, 255], width: 2 } }),
    }));
    const zoomKey = `${analysis.origin[0]},${analysis.origin[1]}|${analysis.radiusM}|${analysis.wide}|${analysis.zoom}`;
    if (analysis.zoom && zoomKey !== bag.zoomKey) {
      bag.zoomKey = zoomKey;
      const target = analysis.wide
        ? { target: new Point({ longitude: analysis.origin[0], latitude: analysis.origin[1] }), zoom: HERE_ZOOM }
        : { target: circle, padding: 48 };
      view.goTo(target, { duration: 500 }).catch(() => {});
    }
  }, [analysis, ready]);

  useEffect(() => {
    const bag = api.current;
    if (!bag?.compareLayer) return;
    const { view, compareLayer, Graphic, Polyline, SimpleLineSymbol } = bag;
    compareLayer.removeAll();
    if (!compareRoute || compareRoute.id === route?.id) return;
    const toLine = (geom) => {
      const rawX = geom.curvePaths?.[0]?.[0]?.[0] ?? geom.paths?.[0]?.[0]?.[0];
      const spatialReference = Math.abs(rawX || 0) > 180 ? { wkid: 102100 } : { wkid: 4326 };
      return new Polyline(geom.curvePaths ? { curvePaths: geom.curvePaths, spatialReference } : { paths: geom.paths, spatialReference });
    };
    const lines = (compareRoute.geometries || []).map(toLine);
    if (!lines.length && compareRoute.vertices?.length) lines.push(new Polyline({ paths: [compareRoute.vertices], spatialReference: { wkid: 4326 } }));
    const halo = new SimpleLineSymbol({ color: [217, 70, 239, 0.3], width: 12, cap: "round", join: "round" });
    const ink = new SimpleLineSymbol({ color: [217, 70, 239, 1], width: 4, cap: "round", join: "round" });
    lines.forEach((geometry) => {
      compareLayer.add(new Graphic({ geometry, symbol: halo }));
      compareLayer.add(new Graphic({ geometry, symbol: ink }));
    });
    const label = (target, text, color) => {
      const at = target?.vertices?.length ? pointAtMeasure(target.vertices, target.measures, target.lengthKm / 2) : null;
      if (!at) return;
      compareLayer.add(new Graphic({
        geometry: new bag.Point({ longitude: at[0], latitude: at[1] }),
        symbol: { type: "text", text, color: [255, 255, 255], haloColor: color, haloSize: 2.5, font: { size: 11, weight: "bold", family: "sans-serif" }, yoffset: 10 },
      }));
    };
    if (route) label(route, `A · ${route.id}`, [8, 145, 178]);
    label(compareRoute, `B · ${compareRoute.id}`, [192, 38, 211]);
    const targets = [...lines, ...bag.overlay.graphics.toArray().map((graphic) => graphic.geometry)];
    if (targets.length) view.goTo({ target: targets, padding: 60 }, { duration: 600 }).catch(() => {});
  }, [compareRoute, route, ready]);

  useEffect(() => {
    const bag = api.current;
    if (!bag?.segmentLayer) return;
    const { view, segmentLayer, Graphic, Point, Polyline, SimpleLineSymbol, SimpleMarkerSymbol } = bag;
    segmentLayer.removeAll();
    if (!route || !segment) return;
    const slice = sliceVertices(route.vertices, route.measures, segment.from, segment.to);
    if (slice.length < 2) return;
    const line = new Polyline({ paths: [slice], spatialReference: { wkid: 4326 } });
    const tone = segmentAccidents(events, segment.from, segment.to);
    segmentLayer.add(new Graphic({ geometry: line, symbol: new SimpleLineSymbol({ color: [255, 255, 255, 1], width: 8, cap: "round", join: "round" }) }));
    segmentLayer.add(new Graphic({ geometry: line, symbol: new SimpleLineSymbol({ color: tone.level === "low" ? [250, 204, 21, 1] : tone.ink, width: 4.5, cap: "round", join: "round" }) }));
    [slice[0], slice[slice.length - 1]].forEach((vertex) => {
      segmentLayer.add(new Graphic({
        geometry: new Point({ longitude: vertex[0], latitude: vertex[1] }),
        symbol: new SimpleMarkerSymbol({ style: "square", size: 8, color: tone.level === "low" ? [250, 204, 21, 1] : tone.ink, outline: { color: [255, 255, 255], width: 1.5 } }),
      }));
    });
    view.goTo({ target: line, padding: 60 }, { duration: 500 }).catch(() => {});
  }, [route, segment, events, ready]);

  useEffect(() => {
    const bag = api.current;
    if (!bag?.view?.container) return;
    bag.view.container.style.cursor = planDraw || planMeasure || planEdit || pickingOrigin || segmentPicking || editing || placing ? "crosshair" : "";
  }, [planDraw, planMeasure, planEdit, pickingOrigin, segmentPicking, editing, placing, ready]);

  useEffect(() => {
    if (!ready || planMeasure) return;
    mapApi.current?.clearMeasure?.();
  }, [planMeasure, ready, mapApi]);

  useEffect(() => {
    if (!ready || !planDraw || !(planVertices || []).length) return;
    mapApi.current?.drawReserve?.(planVertices, planWidth);
  }, [ready, planDraw, planVertices, planWidth, mapApi]);

  useEffect(() => {
    const bag = api.current;
    if (!bag?.cursorLayer || !bag.segmentLayer) return undefined;
    if (!route || segmentStart === null || segmentStart === undefined) return undefined;
    const at = pointAtMeasure(route.vertices, route.measures, segmentStart);
    if (!at) return undefined;
    const marker = new bag.Graphic({
      geometry: new bag.Point({ longitude: at[0], latitude: at[1] }),
      symbol: new bag.SimpleMarkerSymbol({ style: "square", size: 10, color: [22, 163, 74, 1], outline: { color: [255, 255, 255], width: 2 } }),
    });
    bag.segmentLayer.add(marker);
    return () => bag.segmentLayer.remove(marker);
  }, [route, segmentStart, ready]);

  useEffect(() => {
    const bag = api.current;
    if (!bag?.projectLayer) return;
    const { projectLayer, Graphic, Polyline, Point, geometryEngine, SimpleFillSymbol, SimpleLineSymbol, SimpleMarkerSymbol } = bag;
    projectLayer.removeAll();
    if (!route || !project) return;
    const slice = sliceVertices(route.vertices, route.measures, project.startKm, project.endKm);
    if (slice.length > 1) {
      const segment = new Polyline({ paths: [slice], spatialReference: { wkid: 4326 } });
      const buffer = geometryEngine.geodesicBuffer(segment, Number(project.bufferM) || 80, "meters");
      projectLayer.add(new Graphic({
        geometry: buffer,
        symbol: new SimpleFillSymbol({ color: [244, 114, 182, 0.28], outline: { color: [190, 24, 93, 0.9], width: 1.5 } }),
      }));
      projectLayer.add(new Graphic({ geometry: segment, symbol: new SimpleLineSymbol({ color: [190, 24, 93], width: 6 }) }));
    }
    (project.attached || []).forEach((item) => {
      if (!item.point) return;
      projectLayer.add(new Graphic({
        geometry: new Point({ longitude: item.point[0], latitude: item.point[1] }),
        symbol: new SimpleMarkerSymbol({ style: "circle", color: [255, 255, 255, 0], size: 11, outline: { color: [190, 24, 93], width: 2 } }),
      }));
    });
  }, [route, project, ready]);

  useEffect(() => {
    const bag = api.current;
    if (!bag?.cursorLayer) return;
    bag.cursorLayer.removeAll();
    if (!route || !cursor) return;
    const at = pointAtMeasure(route.vertices, route.measures, cursor.measure);
    if (!at) return;
    bag.cursorLayer.add(new bag.Graphic({
      geometry: new bag.Point({ longitude: at[0], latitude: at[1] }),
      symbol: new bag.SimpleMarkerSymbol({
        style: "circle",
        color: [255, 247, 237, 0.98],
        size: 11,
        outline: { color: [120, 53, 15], width: 2.5 },
      }),
    }));
    if (activeEvent && route) {
      const span = activeEvent.kind === "span" ? sliceVertices(route.vertices, route.measures, activeEvent.from, activeEvent.to) : [];
      if (span.length > 1) {
        bag.cursorLayer.add(new bag.Graphic({
          geometry: new bag.Polyline({ paths: [span], spatialReference: { wkid: 4326 } }),
          symbol: new bag.SimpleLineSymbol({ color: [250, 204, 21, 1], width: 8, cap: "round", join: "round" }),
        }));
      }
      const at = pointAtMeasure(route.vertices, route.measures, activeEvent.measure);
      if (at) {
        bag.cursorLayer.add(new bag.Graphic({
          geometry: new bag.Point({ longitude: at[0], latitude: at[1] }),
          symbol: new bag.SimpleMarkerSymbol({
            style: "circle",
            color: [250, 204, 21, 0.95],
            size: 12,
            outline: { color: [255, 255, 255], width: 2 },
          }),
        }));
      }
    }
  }, [route, cursor, activeEvent, ready]);

  useEffect(() => {
    const bag = api.current;
    if (!bag?.placeLayer) return;
    bag.placeLayer.removeAll();
    if (!placeMarks?.start) return;
    const mark = (point, color, label) => {
      bag.placeLayer.add(new bag.Graphic({
        geometry: new bag.Point({ longitude: point[0], latitude: point[1] }),
        symbol: new bag.SimpleMarkerSymbol({
          style: "circle",
          color,
          size: 16,
          outline: { color: [255, 255, 255, 1], width: 2.5 },
        }),
      }));
      bag.placeLayer.add(new bag.Graphic({
        geometry: new bag.Point({ longitude: point[0], latitude: point[1] }),
        symbol: new bag.TextSymbol({
          text: label,
          color: [15, 23, 42, 1],
          haloColor: [255, 255, 255, 1],
          haloSize: 2,
          font: { size: 11, weight: "bold", family: "sans-serif" },
          yoffset: 16,
        }),
      }));
    };
    if (placeMarks.path?.length > 1) {
      bag.placeLayer.add(new bag.Graphic({
        geometry: new bag.Polyline({ paths: [placeMarks.path], spatialReference: { wkid: 4326 } }),
        symbol: new bag.SimpleLineSymbol({ color: [255, 255, 255, 0.95], width: 7, cap: "round", join: "round" }),
      }));
      bag.placeLayer.add(new bag.Graphic({
        geometry: new bag.Polyline({ paths: [placeMarks.path], spatialReference: { wkid: 4326 } }),
        symbol: new bag.SimpleLineSymbol({ color: [14, 165, 233, 0.95], width: 3.5, cap: "round", join: "round" }),
      }));
    }
    mark(placeMarks.start, [22, 163, 74, 0.98], placeMarks.end || placeMarks.line ? "Start" : "Point");
    if (placeMarks.end) mark(placeMarks.end, [220, 38, 38, 0.98], "End");
    if (placeMarks.notice) {
      const at = placeMarks.end || placeMarks.start;
      bag.placeLayer.add(new bag.Graphic({
        geometry: new bag.Point({ longitude: at[0], latitude: at[1] }),
        symbol: new bag.TextSymbol({
          text: placeMarks.notice,
          color: [154, 52, 18, 1],
          haloColor: [255, 247, 237, 1],
          haloSize: 3,
          horizontalAlignment: "left",
          font: { size: 12, weight: "bold", family: "sans-serif" },
          xoffset: 16,
          yoffset: 28,
        }),
      }));
    }
  }, [placeMarks, ready]);

  useEffect(() => {
    const bag = api.current;
    if (!bag?.view || !activeEvent || !route) return;
    const span = activeEvent.kind === "span" ? sliceVertices(route.vertices, route.measures, activeEvent.from, activeEvent.to) : [];
    if (span.length > 1) {
      bag.view.goTo({ target: new bag.Polyline({ paths: [span], spatialReference: { wkid: 4326 } }), padding: 80 }, { duration: 650, easing: "ease-in-out" }).catch(() => {});
      return;
    }
    const at = pointAtMeasure(route.vertices, route.measures, activeEvent.measure);
    if (!at) return;
    bag.view.goTo({ target: new bag.Point({ longitude: at[0], latitude: at[1] }), zoom: 17 }, { duration: 650, easing: "ease-in-out" }).catch(() => {});
  }, [activeEvent, route, ready]);

  useEffect(() => {
    const bag = api.current;
    if (!bag?.lrsLayers || !ready) return;
    const other = compareRoute && compareRoute.id !== route?.id ? compareRoute : null;
    bag.route = route || null;
    bag.compareRoute = other;
    bag.applyRouteEffect?.(route, other);
    bag.alignLines?.();
    bag.paintHotspots?.();
  }, [route, compareRoute, events, editing, ready]);

  useEffect(() => {
    const bag = api.current;
    if (!bag?.accidentLayer) return;
    const accidentId = ACCIDENT_LAYER;
    bag.accidentLayer.removeAll();
    const mark = (target, item) => {
      if (!target?.vertices?.length || !item || item.layerId !== accidentId) return;
      const at = pointAtMeasure(target.vertices, target.measures, item.measure);
      if (!at) return;
      bag.accidentLayer.add(new bag.Graphic({
        geometry: new bag.Point({ longitude: at[0], latitude: at[1] }),
        attributes: { id: item.id },
        symbol: new bag.SimpleMarkerSymbol({
          style: "triangle",
          color: item.color || [220, 38, 38, 0.95],
          size: 14,
          outline: { color: [255, 255, 255, 1], width: 1.5 },
        }),
      }));
    };
    mark(route, activeEvent);
    if (compareRoute && compareRoute.id !== route?.id) mark(compareRoute, compareEvent);
  }, [route, activeEvent, compareRoute, compareEvent, ready]);

  useEffect(() => {
    const bag = api.current;
    if (!bag?.compareCursorLayer) return;
    bag.compareCursorLayer.removeAll();
    if (!compareRoute || compareRoute.id === route?.id) return;
    if (compareCursor) {
      const at = pointAtMeasure(compareRoute.vertices, compareRoute.measures, compareCursor.measure);
      if (at) {
        bag.compareCursorLayer.add(new bag.Graphic({
          geometry: new bag.Point({ longitude: at[0], latitude: at[1] }),
          symbol: new bag.SimpleMarkerSymbol({ style: "circle", color: [253, 244, 255, 0.98], size: 11, outline: { color: [134, 25, 143], width: 2.5 } }),
        }));
      }
    }
    if (compareEvent) {
      const span = compareEvent.kind === "span" ? sliceVertices(compareRoute.vertices, compareRoute.measures, compareEvent.from, compareEvent.to) : [];
      if (span.length > 1) {
        bag.compareCursorLayer.add(new bag.Graphic({
          geometry: new bag.Polyline({ paths: [span], spatialReference: { wkid: 4326 } }),
          symbol: new bag.SimpleLineSymbol({ color: [217, 70, 239, 1], width: 8, cap: "round", join: "round" }),
        }));
      }
      const at = pointAtMeasure(compareRoute.vertices, compareRoute.measures, compareEvent.measure);
      if (at) {
        bag.compareCursorLayer.add(new bag.Graphic({
          geometry: new bag.Point({ longitude: at[0], latitude: at[1] }),
          symbol: new bag.SimpleMarkerSymbol({ style: "circle", color: [217, 70, 239, 0.95], size: 12, outline: { color: [255, 255, 255], width: 2 } }),
        }));
      }
    }
  }, [route, compareRoute, compareCursor, compareEvent, ready]);

  useEffect(() => {
    const bag = api.current;
    if (!bag?.view || !compareEvent || !compareRoute || compareRoute.id === route?.id) return;
    const span = compareEvent.kind === "span" ? sliceVertices(compareRoute.vertices, compareRoute.measures, compareEvent.from, compareEvent.to) : [];
    if (span.length > 1) {
      bag.view.goTo({ target: new bag.Polyline({ paths: [span], spatialReference: { wkid: 4326 } }), padding: 80 }, { duration: 650 }).catch(() => {});
      return;
    }
    const at = pointAtMeasure(compareRoute.vertices, compareRoute.measures, compareEvent.measure);
    if (!at) return;
    bag.view.goTo({ target: new bag.Point({ longitude: at[0], latitude: at[1] }), zoom: 17 }, { duration: 650 }).catch(() => {});
  }, [compareEvent, compareRoute, route, ready]);

  useEffect(() => {
    api.current?.setParcels?.(planning);
  }, [planning, ready]);
  useEffect(() => {
    const bag = api.current;
    if (!bag?.loadAreaRivers) return undefined;
    if (!rivers) {
      bag.clearAreaRivers?.();
      bag.showRivers?.(false);
      return undefined;
    }
    // Do not reload rivers on every sketch click — keeps drawing smooth.
    if (planDraw) return undefined;
    const groups = [route?.vertices, planVertices].filter((path) => (path || []).filter((point) => point?.length === 2).length >= 2);
    if (!groups.length) {
      bag.clearAreaRivers?.();
      return undefined;
    }
    const corridorWidth = planVertices?.length >= 2 ? planWidth : 40;
    const timer = window.setTimeout(
      () => bag.loadAreaRivers(groups, corridorWidth),
      700,
    );
    return () => window.clearTimeout(timer);
  }, [rivers, route, planVertices, planWidth, planDraw, ready]);
  useEffect(() => {
    const bag = api.current;
    if (!bag?.showBuildings) return undefined;
    // With a drawn plan, only corridor footprints from estimatePlan/planLayer
    // should appear — not the full city footprint layer.
    const planActive = (planVertices || []).filter((point) => point?.length === 2).length >= 2;
    if (!buildings || planActive) {
      bag.showBuildings(false);
      return undefined;
    }
    let stop = false;
    signInToLrs().then(({ token }) => {
      if (!stop) bag.showBuildings(true, token);
    }).catch(() => {
      if (!stop) bag.showBuildings(false);
    });
    return () => { stop = true; };
  }, [buildings, planVertices, ready]);

  useEffect(() => {
    const bag = api.current;
    if (!bag?.lrsLayers) return;
    const hidden = new Set(hiddenLayerIds || []);
    bag.lrsLayers.forEach((layer, index) => {
      if (!layer || layer === "pending") return;
      const routeLayer = Boolean(LRS_LAYER_DEFS[index].route);
      layer.visible = !hidden.has(LRS_LAYER_DEFS[index].id) && !(pavement && routeLayer);
    });
    [bag.compareLayer, bag.cursorLayer, bag.segmentLayer, bag.projectLayer, bag.analysisLayer].forEach((layer) => {
      if (layer) layer.visible = !pavement;
    });
    const accidentsOn = !hidden.has(ACCIDENT_LAYER);
    if (bag.hotspotLayer) bag.hotspotLayer.visible = accidentsOn && !pavement;
    if (accidentsOn) bag.ensureAccidents?.(bag.mapExtent?.());
    else bag.paintHotspots?.();
    bag.raiseEditLayers?.();
    bag.refreshExtent?.();
  }, [hiddenLayerIds, editing, ready, pavement]);

  useEffect(() => {
    const bag = api.current;
    if (!ready || !editing || !route || !bag?.drawFeatures) return undefined;
    let cancel = false;
    const hidden = new Set(hiddenLayerIds || []);
    LRS_LAYER_DEFS.forEach((def) => {
      if (def.route || hidden.has(def.id)) return;
      featuresForRoute(def, route).then((layer) => {
        if (!cancel) bag.showRouteLayer?.(def, layer.features || [], true);
      }).catch((error) => console.warn(`[LRS] ${def.title} on ${route.id}`, error));
    });
    return () => { cancel = true; };
  }, [editing, route, hiddenLayerIds, ready]);

  return ref;
}
