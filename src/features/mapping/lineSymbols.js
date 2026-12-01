import { VALUE_COLORS } from "../../config";

/** Fallback edge drawn on both sides of carriageway lines so they read on any basemap. */
export const CARRIAGEWAY_BORDER = [30, 41, 59, 0.85];

/** Fill and casing opacity: soft, so the basemap still shows through. */
const FILL_ALPHA = 0.72;
const BORDER_ALPHA = 0.9;

function toRgba(color) {
  if (Array.isArray(color)) {
    const [r = 0, g = 0, b = 0, a = 1] = color;
    return [r, g, b, a];
  }
  const hex = String(color || "").trim().replace(/^#/, "");
  if (/^[0-9a-f]{6}([0-9a-f]{2})?$/i.test(hex)) {
    const alpha = hex.length === 8 ? parseInt(hex.slice(6, 8), 16) / 255 : 1;
    return [
      parseInt(hex.slice(0, 2), 16),
      parseInt(hex.slice(2, 4), 16),
      parseInt(hex.slice(4, 6), 16),
      alpha,
    ];
  }
  return [100, 116, 139, 1];
}

const cimColor = (rgba) => [rgba[0], rgba[1], rgba[2], Math.round(rgba[3] * 255)];

/**
 * A line with a border: the fill colour on top of a slightly wider stroke.
 * `border` is the edge thickness on each side, in points. The casing uses butt
 * ends so where a wide section meets a narrower one the next section's edge
 * does not cut across this one's fill — the width steps down smoothly.
 */
export function borderedLineSymbol(color, width, border = 1.2, borderColor = CARRIAGEWAY_BORDER) {
  const fill = toRgba(color);
  const edge = toRgba(borderColor);
  const stroke = (rgba, strokeWidth, capStyle) => ({
    type: "CIMSolidStroke",
    enable: true,
    capStyle,
    joinStyle: "Round",
    width: strokeWidth,
    color: cimColor(rgba),
  });
  return {
    type: "cim",
    data: {
      type: "CIMSymbolReference",
      symbol: {
        type: "CIMLineSymbol",
        // First layer draws on top.
        symbolLayers: [stroke(fill, width, "Round"), stroke(edge, width + border * 2, "Butt")],
      },
    },
  };
}

const normKey = (value) =>
  String(value || "").toLowerCase().replace(/[_-]+/g, " ").replace(/\s+/g, " ").trim();

/**
 * Width multiplier for the map zoom: full width when zoomed into streets,
 * easing down to ~40% at country scale so lines don't swamp the map.
 */
export function carriagewayZoomFactor(zoom) {
  if (!Number.isFinite(zoom)) return 1;
  const t = Math.min(Math.max((zoom - 8) / 8, 0), 1);
  // Smoothstep so the change is gentle at both ends.
  return 0.4 + 0.6 * (t * t * (3 - 2 * t));
}

/**
 * Carriageway symbol in road-map style: soft fill of the lane colour, a darker
 * casing of the same hue, width by lane type, scaled by `factor` (zoom).
 */
export function carriagewaySymbol(key, color, width, factor = 1) {
  const rule = VALUE_COLORS[3] || {};
  const name = normKey(key);
  const fill = toRgba(color ?? rule.colors?.[name] ?? "#94a3b8");
  const edge = toRgba(rule.borders?.[name] ?? CARRIAGEWAY_BORDER);
  const base = Number(width ?? rule.widths?.[name] ?? 3);
  const w = Math.max(base * factor, 1.2);
  const border = Math.max(0.9 * factor + 0.25, 0.6);
  return borderedLineSymbol(
    [fill[0], fill[1], fill[2], Math.min(fill[3], FILL_ALPHA)],
    w,
    border,
    [edge[0], edge[1], edge[2], Math.min(edge[3], BORDER_ALPHA)],
  );
}
