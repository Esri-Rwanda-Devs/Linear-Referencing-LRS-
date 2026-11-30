/** Dark edge drawn on both sides of carriageway lines so they read on any basemap. */
export const CARRIAGEWAY_BORDER = [30, 41, 59, 1];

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
 * A line with a border: the fill colour on top of a slightly wider dark stroke.
 * `border` is the edge thickness on each side, in points.
 */
export function borderedLineSymbol(color, width, border = 1.2, borderColor = CARRIAGEWAY_BORDER) {
  const fill = toRgba(color);
  const edge = toRgba(borderColor);
  const stroke = (rgba, strokeWidth) => ({
    type: "CIMSolidStroke",
    enable: true,
    capStyle: "Round",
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
        symbolLayers: [stroke(fill, width), stroke(edge, width + border * 2)],
      },
    },
  };
}
