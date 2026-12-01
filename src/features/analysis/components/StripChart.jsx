import { memo, useEffect, useId, useMemo, useRef, useState } from "react";
import { ACCIDENT_WINDOW_LABEL, GROUPS, LRS_LAYER_DEFS, VALUE_COLORS } from "../../../config";
import { ACCIDENT_LAYER, routeHotspots, segmentAccidents } from "../../mapping/services/lrsService";
import { iconUrl } from "../../mapping/icons";

const ROW_H = 28;
const AXIS_H = 24;
const CHAR_W = 4.4;

function rowsFor() {
  const rows = [];
  GROUPS.forEach((group) => {
    const layers = LRS_LAYER_DEFS.filter((layer) => layer.group === group.id && layer.chart !== false);
    if (!layers.length && group.id !== "PLN") return;
    rows.push({ type: "group", ...group });
    const ordered = group.id === "POI"
      ? [...layers].sort((a, b) => Number(b.title === "Accidents") - Number(a.title === "Accidents"))
      : layers;
    ordered.forEach((layer) => rows.push({ type: "layer", group: group.id, title: layer.title, color: layer.swatch, shape: layer.kind === "point" ? layer.shape : "bar", layerId: layer.id, route: Boolean(layer.route), kind: layer.kind }));
    if (group.id === "PLN") rows.push({ type: "layer", group: "PLN", title: "Projects", color: group.color, shape: "bar" });
  });
  return rows;
}

function visibleRows(hiddenLayerIds) {
  const hidden = new Set(hiddenLayerIds || []);
  const rows = rowsFor().filter((row) => row.type !== "layer" || row.layerId == null || !hidden.has(row.layerId));
  return rows.filter((row, index) => {
    if (row.type !== "group") return true;
    for (let cursor = index + 1; cursor < rows.length; cursor += 1) {
      if (rows[cursor].type === "group") return false;
      if (rows[cursor].group === row.id) return true;
    }
    return false;
  });
}

export function ChartSymbol({ shape, color, x, y, size = 1 }) {
  const href = iconUrl(shape, color);
  if (href) {
    const box = 16 * size;
    return <image href={href} x={x - box / 2} y={y - box / 2} width={box} height={box} />;
  }
  const s = size;
  if (shape === "triangle") return <polygon points={`${x},${y - 6 * s} ${x - 5 * s},${y + 4 * s} ${x + 5 * s},${y + 4 * s}`} fill={color} />;
  if (shape === "diamond") return <polygon points={`${x},${y - 5.5 * s} ${x + 4.5 * s},${y} ${x},${y + 5.5 * s} ${x - 4.5 * s},${y}`} fill={color} />;
  if (shape === "square") return <rect x={x - 4 * s} y={y - 4 * s} width={8 * s} height={8 * s} fill={color} />;
  if (shape === "circle") return <circle cx={x} cy={y} r={4 * s} fill={color} />;
  if (shape === "bar") return <rect x={x - 6 * s} y={y - 3 * s} width={12 * s} height={6 * s} rx="1.5" fill={color} />;
  if (shape === "plus") return <path d={`M ${x - 4 * s} ${y} H ${x + 4 * s} M ${x} ${y - 4 * s} V ${y + 4 * s}`} stroke={color} strokeWidth="1.8" />;
  return (
    <g stroke={color} strokeWidth="1.8">
      <path d={`M ${x - 4 * s} ${y - 4 * s} L ${x + 4 * s} ${y + 4 * s}`} />
      <path d={`M ${x + 4 * s} ${y - 4 * s} L ${x - 4 * s} ${y + 4 * s}`} />
    </g>
  );
}

const MIN_CHARS = 6;

/** True for colours dark enough to need white label text. */
function isDark(color) {
  const hex = typeof color === "string" && /^#([0-9a-f]{6})([0-9a-f]{2})?$/i.exec(color);
  if (!hex) return false;
  const n = parseInt(hex[1], 16);
  const alpha = hex[2] ? parseInt(hex[2], 16) / 255 : 1;
  const luminance = (0.299 * ((n >> 16) & 255) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255;
  // Translucent colours are judged as drawn over the light chart background.
  return luminance * alpha + (1 - alpha) < 0.5;
}

/** Returns the label that fits in maxPx, or "" when it would be squeezed below a readable length. */
function fitText(text, maxPx, charW = CHAR_W) {
  const max = Math.floor(maxPx / charW);
  if (text.length <= max) return text;
  if (max < MIN_CHARS) return "";
  return `${text.slice(0, max - 1)}…`;
}

/** Joins touching spans that carry the same label so one name is drawn per run. */
function mergeRuns(items) {
  const sorted = [...items].sort((a, b) => a.from - b.from);
  const runs = [];
  sorted.forEach((item) => {
    const last = runs[runs.length - 1];
    if (last && last.name === item.name && last.color === item.color && item.from <= last.to + 0.01) {
      last.to = Math.max(last.to, item.to);
      last.items.push(item);
    } else {
      runs.push({ name: item.name, from: item.from, to: item.to, color: item.color, items: [item] });
    }
  });
  return runs;
}

/** Splits overlapping spans so each value keeps its own colour instead of one bar covering the others. */
function separateRuns(items) {
  if (items.length < 2) return mergeRuns(items);
  const cuts = [...new Set(items.flatMap((item) => [item.from, item.to]))].sort((a, b) => a - b);
  const pieces = [];
  for (let index = 0; index < cuts.length - 1; index += 1) {
    const start = cuts[index];
    const end = cuts[index + 1];
    if (end - start < 1e-6) continue;
    const mid = (start + end) / 2;
    const covering = items.filter((item) => item.from <= mid + 1e-9 && item.to >= mid - 1e-9);
    if (!covering.length) continue;
    covering.sort((left, right) => (left.to - left.from) - (right.to - right.from) || left.from - right.from);
    const chosen = covering[0];
    const last = pieces[pieces.length - 1];
    if (last && last.name === chosen.name && last.color === chosen.color && Math.abs(last.to - start) < 1e-4) {
      last.to = end;
      if (!last.items.includes(chosen)) last.items.push(chosen);
    } else {
      pieces.push({ name: chosen.name, from: start, to: end, color: chosen.color, items: [chosen] });
    }
  }
  return pieces;
}

/** Distinct attribute values with their colours for one layer bucket, longest total length first. */
function valueColorsOf(bucket) {
  if (!bucket?.spans?.length) return [];
  if (bucket.values) return bucket.values;
  const byName = new Map();
  bucket.spans.forEach((item) => {
    const key = `${item.name}|${item.color}`;
    const entry = byName.get(key) || { key, name: item.name, color: item.color, km: 0 };
    entry.km += Math.max(0, item.to - item.from);
    byName.set(key, entry);
  });
  bucket.values = [...byName.values()].sort((a, b) => b.km - a.km);
  return bucket.values;
}

const legendLabel = (key) => (/^\d+$/.test(key) ? `${key} km/h` : key.replace(/\b\w/g, (char) => char.toUpperCase()));

/** Colour categories configured in VALUE_COLORS, one group per layer. */
function ValueLegend() {
  const groups = LRS_LAYER_DEFS.filter((def) => VALUE_COLORS[def.id] && def.chart !== false);
  if (!groups.length) return null;
  return (
    <div className="value-legend">
      {groups.map((def) => (
        <span key={def.id} className="value-legend-group">
          <b>{def.title}</b>
          {Object.entries(VALUE_COLORS[def.id].colors).map(([key, color]) => (
            <span key={key} className="value-legend-chip"><i style={{ background: color }} />{legendLabel(key)}</span>
          ))}
        </span>
      ))}
      <span className="value-legend-group">
        <b>{`Accidents per km (${ACCIDENT_WINDOW_LABEL})`}</b>
        <span className="value-legend-chip"><i style={{ background: "#dc2626" }} />Above 15</span>
        <span className="value-legend-chip"><i style={{ background: "#facc15" }} />5 to 15</span>
        <span className="value-legend-chip"><i style={{ background: "#94a3b8" }} />Under 5 · points</span>
      </span>
    </div>
  );
}

/** Whole-road overview: the thumb is the station window, the orange tick is the cursor. Drag or click to move along the road. */
function RoadSlider({ lengthKm, from, to, cursor, events, onWindow }) {
  const trackRef = useRef(null);
  const dragRef = useRef(null);
  const span = to - from;
  const pct = (measure) => `${Math.max(0, Math.min(100, (measure / lengthKm) * 100))}%`;
  const measureAt = (clientX) => {
    const rect = trackRef.current.getBoundingClientRect();
    return ((clientX - rect.left) / rect.width) * lengthKm;
  };
  const centreOn = (measure) => onWindow(measure - span / 2, measure + span / 2);

  const onPointerDown = (event) => {
    event.preventDefault();
    const measure = measureAt(event.clientX);
    const onThumb = measure >= from && measure <= to;
    dragRef.current = { offset: onThumb ? measure - from : span / 2 };
    if (!onThumb) centreOn(measure);
    event.currentTarget.setPointerCapture(event.pointerId);
  };
  const onPointerMove = (event) => {
    if (!dragRef.current) return;
    const start = measureAt(event.clientX) - dragRef.current.offset;
    onWindow(start, start + span);
  };
  const onPointerUp = () => { dragRef.current = null; };

  const poiTicks = useMemo(() => {
    const BINS = 320;
    const bins = new Array(BINS);
    events.forEach((item) => {
      if (item.kind === "span") return;
      const index = Math.max(0, Math.min(BINS - 1, Math.floor((item.measure / lengthKm) * BINS)));
      const bin = bins[index] || (bins[index] = { count: 0, color: item.color });
      bin.count += 1;
    });
    return bins.map((bin, index) => (bin
      ? <i key={index} className="road-slider-poi" style={{ left: `${((index + 0.5) / BINS) * 100}%`, background: bin.color, opacity: Math.min(0.9, 0.35 + bin.count * 0.08) }} />
      : null));
  }, [events, lengthKm]);
  return (
    <div className="road-slider">
      <span className="road-slider-end">0</span>
      <div
        ref={trackRef}
        className="road-slider-track"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
      >
        {poiTicks}
        <div className="road-slider-thumb" style={{ left: pct(from), width: `${Math.max(0.6, (span / lengthKm) * 100)}%` }} />
        {cursor && <div className="road-slider-cursor" style={{ left: pct(cursor.measure) }} />}
      </div>
      <span className="road-slider-end">{lengthKm.toFixed(1)} km</span>
    </div>
  );
}

function StripChart({ fill = false, events, projects, route, windowKm, cursor, segment, segmentStart = null, selectingSegment, onSegmentPoint, activeEventId, attachedIds, onWindow, onHoverMeasure, onSegment, onPickProject, onSelectEvent, hiddenLayerIds = [] }) {
  const [drag, setDrag] = useState(null);
  const clipId = `plot-clip-${useId().replace(/:/g, "")}`;
  const rows = visibleRows(hiddenLayerIds);
  const labelW = 150;
  const wrapRef = useRef(null);
  const [width, setWidth] = useState(1100);
  useEffect(() => {
    const node = wrapRef.current;
    if (!node || typeof ResizeObserver === "undefined") return undefined;
    const observer = new ResizeObserver(([entry]) => {
      const next = Math.round(entry.contentRect.width);
      if (next > 0) setWidth(Math.max(380, next));
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  const [availH, setAvailH] = useState(0);
  useEffect(() => {
    const wrap = wrapRef.current;
    const pane = wrap?.parentElement;
    if (!fill || !pane || typeof ResizeObserver === "undefined") return undefined;
    const measure = () => {
      const svg = wrap.querySelector("svg.chart");
      const top = wrap.getBoundingClientRect().top - pane.getBoundingClientRect().top + pane.scrollTop;
      const extras = wrap.offsetHeight - (svg ? svg.getBoundingClientRect().height : 0);
      setAvailH(Math.max(0, Math.floor(pane.clientHeight - top - extras - 2)));
    };
    const observer = new ResizeObserver(measure);
    observer.observe(pane);
    measure();
    return () => observer.disconnect();
  }, [fill]);
  const right = width - 8;
  const plotW = right - labelW - 4;
  const groupCount = rows.filter((row) => row.type === "group").length;
  const layerCount = Math.max(1, rows.length - groupCount);
  const layerH = fill && availH
    ? Math.max(ROW_H, Math.min(48, Math.floor((availH - AXIS_H - 8 - groupCount * ROW_H) / layerCount)))
    : ROW_H;
  const rowY = [];
  let rowBottom = AXIS_H;
  rows.forEach((row) => {
    rowY.push(rowBottom);
    rowBottom += row.type === "group" ? ROW_H : layerH;
  });
  const height = rowBottom + 8;
  const barH = Math.round(Math.min(24, layerH * 0.7));
  const pointScale = Math.max(1, Math.min(1.45, (layerH - 8) / 16));
  const labelFont = Math.min(14, 12 + Math.max(0, layerH - ROW_H) * 0.12);
  const charW = CHAR_W * (labelFont / 7.5);
  const [from, to] = windowKm;
  const span = Math.max(0.2, to - from);
  const xOf = (measure) => labelW + ((measure - from) / span) * plotW;
  const clampX = (x) => Math.max(labelW, Math.min(right, x));
  const measureOf = (clientX, svg) => {
    const rect = svg.getBoundingClientRect();
    const local = ((clientX - rect.left) / rect.width) * width;
    return from + ((local - labelW) / plotW) * span;
  };

  const ticks = [];
  const step = span > 40 ? 5 : span > 16 ? 2 : span > 4 ? 1 : 0.5;
  for (let m = Math.ceil(from / step) * step; m <= to; m += step) ticks.push(Number(m.toFixed(2)));

  const svgRef = useRef(null);
  useEffect(() => {
    const node = svgRef.current;
    if (!node) return undefined;
    const onWheel = (event) => {
      const zoomIn = event.deltaY < 0;
      const atMaximum = span <= 0.51;
      if (zoomIn && atMaximum) return;
      event.preventDefault();
      const delta = event.deltaY > 0 ? span * 0.08 : -span * 0.08;
      const mid = (from + to) / 2;
      const next = Math.max(0.5, span + delta);
      onWindow(mid - next / 2, mid + next / 2);
    };
    node.addEventListener("wheel", onWheel, { passive: false });
    return () => node.removeEventListener("wheel", onWheel);
  }, [from, to, span, onWindow]);

  const selectingRef = useRef(selectingSegment);
  selectingRef.current = selectingSegment;
  const selectRef = useRef(onSelectEvent);
  selectRef.current = onSelectEvent;
  const projectRef = useRef(onPickProject);
  projectRef.current = onPickProject;
  const hoverRef = useRef(onHoverMeasure);
  hoverRef.current = onHoverMeasure;
  const hoverFrame = useRef(0);
  const hoverAt = (measure) => {
    if (hoverFrame.current) cancelAnimationFrame(hoverFrame.current);
    hoverFrame.current = requestAnimationFrame(() => {
      hoverFrame.current = 0;
      hoverRef.current(measure);
    });
  };

  const byLayer = useMemo(() => {
    const index = new Map();
    events.forEach((item) => {
      const bucket = index.get(item.layerId) || { spans: [], points: [] };
      (item.kind === "span" ? bucket.spans : bucket.points).push(item);
      index.set(item.layerId, bucket);
    });
    index.forEach((bucket) => {
      bucket.spans.sort((a, b) => a.from - b.from);
      bucket.points.sort((a, b) => a.measure - b.measure);
    });
    return index;
  }, [events]);

  const attachedKey = (attachedIds || []).join("|");
  const rowsSvg = useMemo(() => {
    const attached = new Set(attachedKey ? attachedKey.split("|") : []);
    const pick = (item) => (event) => {
      event.stopPropagation();
      if (selectingRef.current) return;
      if (item.group === "NET") return;
      if (item.group === "PLN") projectRef.current?.(item);
      else selectRef.current?.(item);
    };
    const firstAtOrAfter = (list, measure) => {
      let lo = 0;
      let hi = list.length;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (list[mid].measure < measure) lo = mid + 1;
        else hi = mid;
      }
      return lo;
    };
    const tooltip = (item, range) => [`${item.title ? `${item.title}: ` : ""}${item.name}`, range, ...(item.details || []).map(([label, value]) => `${label}: ${value}`)].join("\n");

    return rows.map((row, index) => {
      const y = rowY[index];
      if (row.type === "group") {
        return (
          <g key={`${row.id}-g`}>
            <rect x="0" y={y + 2} width={labelW - 8} height={ROW_H - 4} rx="3" fill={row.color} />
            <text x="8" y={y + 18} fill="#fff" fontSize="12" fontWeight="700">{row.label}</text>
            <text x={labelW + 6} y={y + 18} fill="#94a3b8" fontSize="11">{row.hint}</text>
          </g>
        );
      }
      const yMid = y + layerH / 2;
      let spans;
      let points;
      if (row.group === "PLN") {
        spans = projects.map((project) => ({
          ...project,
          kind: "span",
          from: project.startKm,
          to: project.endKm,
          color: project.priority === "High" ? "#be123c" : "#fb7185",
          name: project.name,
          group: "PLN",
        })).filter((item) => item.to >= from && item.from <= to);
        points = [];
      } else if (row.route) {
        spans = route ? [{
          id: `route-${route.id}`,
          kind: "span",
          from: 0,
          to: route.lengthKm,
          color: row.color,
          name: `${route.id}${route.trajectory && route.trajectory !== route.id && route.trajectory !== "Road Network" ? ` · ${route.trajectory}` : ""} · ${route.lengthKm.toFixed(2)} km`,
          title: "Road Network",
          group: "NET",
        }].filter((item) => item.to >= from && item.from <= to) : [];
        points = [];
      } else {
        const bucket = byLayer.get(row.layerId) || { spans: [], points: [] };
        spans = bucket.spans.filter((item) => item.to >= from && item.from <= to);
        const startAt = firstAtOrAfter(bucket.points, from);
        const endAt = firstAtOrAfter(bucket.points, to + 1e-9);
        const routeEnd = route?.lengthKm;
        points = bucket.points.slice(startAt, endAt).filter((item) => !(routeEnd > 0) || item.measure <= routeEnd + 0.005);
      }
      const runs = row.layerId === 5 || row.layerId === 14 ? separateRuns(spans) : mergeRuns(spans);

      const iconPx = 16 * pointScale;
      const minGap = iconPx + 6;
      const laneEnd = [-Infinity, -Infinity];
      const drawn = [];
      points.forEach((item) => {
        const x = xOf(item.measure);
        const lane = x - laneEnd[0] >= minGap || x - laneEnd[0] >= x - laneEnd[1] ? 0 : 1;
        laneEnd[lane] = x;
        drawn.push({ item, x, lane, hidden: 0 });
      });

      const hotspots = row.layerId === ACCIDENT_LAYER
        ? routeHotspots((byLayer.get(row.layerId) || { points: [] }).points, route?.lengthKm).spans.filter((span) => span.to >= from && span.from <= to)
        : [];

      let labelEnd = -Infinity;
      return (
        <g key={`${row.group}-${row.title}`}>
          {row.kind === "line" && !row.route && valueColorsOf(byLayer.get(row.layerId)).length > 0
            ? valueColorsOf(byLayer.get(row.layerId)).slice(0, 4).map((value, chip) => (
              <rect key={value.key || value.name} x={7 + chip * 3.5} y={yMid - 4} width="3.5" height="8" fill={value.color} />
            ))
            : <ChartSymbol shape={row.shape} color={row.color} x={14} y={yMid} size={1} />}
          <text x="28" y={yMid + 4} fill="var(--chart-label)" fontSize="12.5">{row.title}</text>
          <line x1={labelW} x2={right} y1={yMid} y2={yMid} stroke="var(--chart-grid)" />
          <g clipPath={`url(#${clipId})`}>
            {row.layerId === 14 && (
              <rect x={labelW} y={y + 1} width={Math.max(0, right - labelW)} height={Math.max(4, layerH - 2)} fill={VALUE_COLORS[14].colors[0]} />
            )}
            {hotspots.map((span) => {
              const x1 = clampX(xOf(span.from));
              const x2 = clampX(xOf(span.to));
              const text = fitText(`${span.count} accidents`, x2 - x1 - 8, charW * 0.85);
              return (
                <g key={`hot-${span.bin}`} pointerEvents="none">
                  <rect x={x1} y={y + 1} width={Math.max(1.5, x2 - x1)} height={Math.max(4, layerH - 2)} fill={span.color} opacity={span.level === "high" ? 0.55 : 0.6} />
                  <rect x={x1} y={y + layerH - 5} width={Math.max(1.5, x2 - x1)} height="4" fill={span.color} />
                  {text && (
                    <text x={x2 - 4} y={y + 10} textAnchor="end" fontSize={labelFont * 0.8} fontWeight="700" fill={span.level === "high" ? "#7f1d1d" : "#713f12"}
                      stroke="var(--chart-halo)" strokeWidth="2.5" strokeLinejoin="round" paintOrder="stroke">{text}</text>
                  )}
                </g>
              );
            })}
            {runs.map((run, runIndex) => {
              const x1 = clampX(xOf(run.from));
              const x2 = clampX(xOf(run.to));
              const band = row.layerId === 5 || row.layerId === 2;
              const first = run.items[0];
              return (
                <rect key={`r-${runIndex}`} x={x1} y={band ? y + 1 : yMid - barH / 2} width={Math.max(1.5, x2 - x1)} height={band ? Math.max(4, layerH - 2) : barH} rx={band ? 0 : 2} fill={run.color}
                  stroke={band ? "none" : "#ffffff"} strokeWidth={band ? 0 : 0.8} style={{ cursor: "pointer" }} onClick={pick(first)}>
                  <title>{tooltip({ ...first, title: "" }, `${run.from.toFixed(3)} – ${run.to.toFixed(3)} km${run.items.length > 1 ? ` · ${run.items.length} records` : ""}`)}</title>
                </rect>
              );
            })}
            {runs.map((run, runIndex) => {
              const x1 = clampX(xOf(run.from));
              const x2 = clampX(xOf(run.to));
              const start = Math.max(x1 + 4, labelEnd + 6);
              const text = fitText(run.name, x2 - start - 4, charW);
              if (!text) return null;
              labelEnd = start + text.length * charW;
              const dark = isDark(run.color);
              return (
                <text key={`t-${runIndex}`} x={start} y={yMid + labelFont * 0.36} fontSize={labelFont} fontWeight="600" fill={dark ? "#ffffff" : "#111827"} pointerEvents="none">{text}</text>
              );
            })}
            {drawn.map(({ item, x, lane }, drawIndex) => {
              const active = item.id === activeEventId;
              const isAttached = attached.has(item.id);
              const yPoint = yMid + (lane === 0 ? 0 : Math.min(9, layerH * 0.24));
              const next = drawn[drawIndex + 1];
              const room = Math.min(140, (next ? next.x : right) - x - iconPx);
              let label = null;
              if (x > labelEnd + 8 && room > 0) {
                const text = fitText(item.name, room, charW);
                if (text) {
                  label = <text x={x + iconPx * 0.55} y={yPoint + labelFont * 0.35} fontSize={labelFont} fontWeight="600" fill="var(--chart-label)" pointerEvents="none"
                    stroke="var(--chart-halo)" strokeWidth="3" strokeLinejoin="round" paintOrder="stroke">{text}</text>;
                  labelEnd = x + iconPx * 0.55 + text.length * charW;
                }
              }
              return (
                <g key={item.id} style={{ cursor: "pointer" }} onClick={pick(item)}>
                  <title>{tooltip(item, `${item.measure.toFixed(3)} km`)}</title>
                  {isAttached && <circle cx={x} cy={yPoint} r="8" fill="none" stroke="#be185d" strokeWidth="1.5" />}
                  {active && <circle cx={x} cy={yPoint} r="8" fill="none" stroke="#facc15" strokeWidth="2" />}
                  <ChartSymbol shape={item.shape} color={item.color} x={x} y={yPoint} size={pointScale} />
                  {label}
                </g>
              );
            })}
          </g>
        </g>
      );
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [byLayer, projects, route, from, to, width, layerH, activeEventId, attachedKey, clipId]);

  return (
    <div className="chart-wrap" ref={wrapRef}>
      <svg
        ref={svgRef}
        viewBox={`0 0 ${width} ${height}`}
        className={`chart${selectingSegment ? " selecting" : ""}`}
        onMouseDown={(event) => {
          if (!selectingSegment) return;
          const measure = Math.max(from, Math.min(to, measureOf(event.clientX, event.currentTarget)));
          event.preventDefault();
          setDrag({ start: measure, end: measure });
        }}
        onMouseMove={(event) => {
          const measure = measureOf(event.clientX, event.currentTarget);
          if (drag) setDrag({ ...drag, end: Math.max(from, Math.min(to, measure)) });
          if (measure >= from && measure <= to) hoverAt(measure);
        }}
        onMouseUp={() => {
          if (!drag) return;
          if (Math.abs(drag.end - drag.start) > span * 0.005) onSegment?.(drag.start, drag.end);
          else onSegmentPoint?.(drag.start);
          setDrag(null);
        }}
        onMouseLeave={() => {
          if (drag && Math.abs(drag.end - drag.start) > span * 0.005) onSegment?.(drag.start, drag.end);
          setDrag(null);
        }}
        onClick={(event) => {
          if (selectingSegment) return;
          const measure = measureOf(event.clientX, event.currentTarget);
          if (measure >= from && measure <= to) onHoverMeasure(measure);
        }}
      >
        <defs>
          <clipPath id={clipId}>
            <rect x={labelW} y="0" width={right - labelW} height={height} />
          </clipPath>
        </defs>
        <rect x="0" y="0" width={width} height={height} fill="var(--chart-bg)" />
        {ticks.map((tick) => (
          <g key={tick}>
            <line x1={xOf(tick)} x2={xOf(tick)} y1={AXIS_H - 4} y2={height - 4} stroke="var(--chart-grid)" />
            <text x={xOf(tick)} y="16" textAnchor="middle" fontSize="9" fill="var(--chart-muted)">{step < 1 ? tick.toFixed(1) : tick.toFixed(0)}</text>
          </g>
        ))}
        {rowsSvg}
        {(() => {
          const band = drag ? { from: Math.min(drag.start, drag.end), to: Math.max(drag.start, drag.end) } : segment;
          if (!band || band.to < from || band.from > to) return null;
          const x1 = clampX(xOf(band.from));
          const x2 = clampX(xOf(band.to));
          const accidents = segmentAccidents(events, band.from, band.to);
          const tone = accidents?.level === "high"
            ? { fill: "#dc2626", stroke: "#b91c1c", text: "#991b1b" }
            : accidents?.level === "watch"
              ? { fill: "#facc15", stroke: "#ca8a04", text: "#854d0e" }
              : { fill: "#facc15", stroke: "#ca8a04", text: "#854d0e" };
          const note = accidents && accidents.level !== "low" ? ` · ${accidents.count} accidents` : "";
          return (
            <g pointerEvents="none">
              <rect x={x1} y={AXIS_H - 4} width={Math.max(1, x2 - x1)} height={height - AXIS_H} fill={tone.fill} opacity="0.18" />
              <line x1={x1} x2={x1} y1={AXIS_H - 4} y2={height - 4} stroke={tone.stroke} strokeWidth="1.2" strokeDasharray="3 2" />
              <line x1={x2} x2={x2} y1={AXIS_H - 4} y2={height - 4} stroke={tone.stroke} strokeWidth="1.2" strokeDasharray="3 2" />
              <text x={(x1 + x2) / 2} y={AXIS_H + 2} textAnchor="middle" fontSize="8" fontWeight="700" fill={tone.text}
                stroke="var(--chart-halo)" strokeWidth="2.5" strokeLinejoin="round" paintOrder="stroke">
                {`${band.from.toFixed(2)} – ${band.to.toFixed(2)} km (${(band.to - band.from).toFixed(2)} km)${note}`}
              </text>
            </g>
          );
        })()}
        {segmentStart !== null && segmentStart >= from && segmentStart <= to && (
          <g pointerEvents="none">
            <line x1={xOf(segmentStart)} x2={xOf(segmentStart)} y1={AXIS_H - 4} y2={height - 4} stroke="#16a34a" strokeWidth="1.6" strokeDasharray="4 2" />
            <text x={xOf(segmentStart) + 4} y={AXIS_H + 2} fontSize="8" fontWeight="700" fill="#22c55e" stroke="var(--chart-halo)" strokeWidth="2.5" strokeLinejoin="round" paintOrder="stroke">
              {`From ${segmentStart.toFixed(2)} km · click the end`}
            </text>
          </g>
        )}
        {route && (() => {
          const roadIndex = rows.findIndex((row) => row.route);
          if (roadIndex < 0) return null;
          const yMid = rowY[roadIndex] + layerH / 2;
          const r = Math.max(4, Math.min(7, barH / 2 + 1));
          return (
            <g pointerEvents="none">
              {from <= 0.0001 && <circle cx={xOf(0)} cy={yMid} r={r} fill="#16a34a" stroke="#fff" strokeWidth="1.5"><title>Route start · 0 km</title></circle>}
              {to >= route.lengthKm - 0.0001 && <circle cx={xOf(route.lengthKm)} cy={yMid} r={r} fill="#dc2626" stroke="#fff" strokeWidth="1.5"><title>{`Route end · ${route.lengthKm.toFixed(2)} km`}</title></circle>}
            </g>
          );
        })()}
        {cursor && cursor.measure >= from && cursor.measure <= to && (
          <g pointerEvents="none">
            <line x1={xOf(cursor.measure)} x2={xOf(cursor.measure)} y1="20" y2={height - 2} stroke="#ea580c" strokeWidth="2" />
            <rect x={xOf(cursor.measure) - 24} y="2" width="48" height="16" rx="3" fill="#ea580c" />
            <text x={xOf(cursor.measure)} y="14" textAnchor="middle" fontSize="10" fontWeight="700" fill="#fff">{cursor.measure.toFixed(2)}</text>
          </g>
        )}
      </svg>
      {route?.lengthKm > 0 && (
        <RoadSlider lengthKm={route.lengthKm} from={from} to={to} cursor={cursor} events={events} onWindow={onWindow} />
      )}
      <ValueLegend />
      <div className="chart-help">Scroll to zoom the station window. At the closest zoom, scroll moves the chart. Click a symbol to show it on the map. Measures are kilometres from the route origin.</div>
    </div>
  );
}

export default memo(StripChart);
export { rowsFor };
